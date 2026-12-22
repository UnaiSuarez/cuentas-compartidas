/**
 * Hook para "Limpieza en casa".
 *
 * Tareas en: /groups/{groupId}/cleaningTasks/{date_slotId}
 * Solo existe documento cuando el estado se aparta de "pendiente"
 * (alguien se apunta / el admin asigna / se marca hecho / se detecta un fallo).
 * Ver utils/calculateCleaningRotation.js para la resolución de asignado por defecto.
 */

import { useState, useCallback, useEffect } from 'react'
import {
  doc, setDoc, updateDoc, deleteField,
  collection, addDoc, getDocs, serverTimestamp,
  runTransaction, writeBatch, onSnapshot,
} from 'firebase/firestore'
import { addDays, getISODay, differenceInCalendarDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { db } from '../config/firebase'
import { useApp } from '../context/AppContext'
import { useChat } from './useChat'
import {
  autoAssignee, buildCalendarDays, taskKeyOf, todayStr, dateStr, slotsForDate, includeOutstandingCheckDisputes,
  upcomingTurnsFor, personalScheduleEnabled,
} from '../utils/calculateCleaningRotation'
import { scheduleDay } from '../utils/cleaningSchedule'
import { activeFinesForTask, nextCleaningFineId } from '../utils/cleaningFines'
import { cleaningFineSnapshot, checklistItemsForSlot } from '../utils/cleaningPenalty'
import { disputeCleaningChecks, reportCleaningChecks, resolveCleaningCheckReview } from '../utils/cleaningCheckDisputes'
import {
  notifyCleaningAssigned,
  notifyCleaningMissed, notifyCleaningUnassigned, notifyCleaningJustification,
} from '../utils/pushNotifications'

const CHECK_WINDOW_PAST = 14 // días hacia atrás a revisar en busca de fallos
const CHECK_WINDOW_NEXT = 1  // días hacia delante a avisar de huecos sin apuntar

export function useCleaning() {
  const {
    groupId, userProfile, groupMembers,
    cleaningTasks, cleaningSettings, fines, updateCleaningSettings,
  } = useApp()
  const { sendSystemMessage } = useChat()
  const [submitting, setSubmitting] = useState(false)
  const [error,      setError]      = useState(null)
  const [checkReviewState, setCheckReviewState] = useState({ groupId: null, reviews: [] })
  const checkReviews = checkReviewState.groupId === groupId ? checkReviewState.reviews : []
  useEffect(() => {
    if (!groupId) return
    return onSnapshot(collection(db, 'groups', groupId, 'cleaningCheckReviews'),
      snap => setCheckReviewState({ groupId, reviews: snap.docs.map(item => ({ id: item.id, ...item.data() })) }),
      cause => setError(`No se pudieron cargar las dudas: ${cause.message}`))
  }, [groupId])

  const tasksByKey = {}
  cleaningTasks.forEach(t => { tasksByKey[taskKeyOf(t.date, t.slotId)] = t })

  function taskRef(taskKey) {
    return doc(db, 'groups', groupId, 'cleaningTasks', taskKey)
  }

  async function recordActivity(event) {
    await addDoc(collection(db, 'groups', groupId, 'cleaningActivity'), {
      ...event,
      createdAt: serverTimestamp(),
    })
  }

  function activityBase(slot) {
    return {
      taskKey: slot.taskKey,
      date: slot.date,
      zoneLabel: slot.zoneLabel,
      zoneId: slot.zoneId,
    }
  }

  /** Revierte todas las multas activas de una tarea, incluidas duplicadas antiguas. */
  async function reverseTaskFines(taskKey, exceptFineId = null) {
    const linkedFines = activeFinesForTask(fines, taskKey)
      .filter(fine => fine.id !== exceptFineId)
    await Promise.all(linkedFines.map(fine => updateDoc(doc(db, 'groups', groupId, 'fines', fine.id), {
      status: 'reversed',
      reversedAt: serverTimestamp(),
      reversedBy: userProfile?.id || null,
      reversedByName: userProfile?.name || 'Alguien',
    })))
  }


  // ── Horario personal (día preferido y cambios puntuales de turno) ──
  function scheduleRef(uid, kind, week) {
    return doc(db, 'groups', groupId, 'cleaningSchedule', `${uid}_${kind}_${week}`)
  }

  /** Próximos turnos de la persona (con la fecha real que les corresponde). */
  function myUpcomingTurns(weeks = 6) {
    if (!userProfile) return []
    return upcomingTurnsFor(userProfile.id, groupMembers, cleaningSettings, todayStr(), weeks)
  }

  /**
   * Guarda mi día preferido (1=lunes..7=domingo; null = el día del grupo).
   * Vale desde el lunes de la semana que viene: nunca cambia semanas ya
   * empezadas, así no puede dejar un turno de esta semana "atrasado" de golpe.
   */
  async function setMyPreferredDay(day) {
    if (!groupId || !userProfile) return
    const uid = userProfile.id
    if (!cleaningSettings.scheduleReady) throw new Error('Espera a que se cargue tu horario.')
    const today = new Date(`${todayStr()}T00:00:00`)
    const week = scheduleDay(dateStr(addDays(today, 8 - getISODay(today))))
    setSubmitting(true)
    setError(null)
    try {
      await setDoc(scheduleRef(uid, 'preferred', week), {
        uid, kind: 'preferred', week, day: day || 0, updatedAt: serverTimestamp(),
      })
    } catch (e) {
      setError('No se pudo guardar tu día: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Mueve SOLO mi turno de esa semana a otro día (de lunes a domingo, hoy o
   * después). `newDate = null` deshace el cambio y vuelve a mi día habitual.
   */
  async function moveMyTurn(turn, newDate) {
    if (!groupId || !userProfile || !turn) return
    if (!cleaningSettings.scheduleReady) throw new Error('Espera a que se cargue tu horario.')
    const uid = userProfile.id
    const today = todayStr()
    const zones = cleaningSettings.zones || []
    const target = newDate ?? turn.usualDate
    if (target < today || target < turn.mondayKey || target > turn.sundayKey || target < cleaningSettings.startDate) {
      throw new Error('Elige un día de esa misma semana que no haya pasado.')
    }
    if (turn.date < today) throw new Error('Ese turno ya ha pasado y no se puede mover.')
    const week = scheduleDay(turn.mondayKey)
    const ref = scheduleRef(uid, 'move', week)

    setSubmitting(true)
    setError(null)
    try {
      await runTransaction(db, async tx => {
        const refs = zones.map(zone => taskRef(taskKeyOf(turn.date, zone.id)))
        const [existing, ...tasks] = await Promise.all([tx.get(ref), ...refs.map(task => tx.get(task))])
        const saved = existing.data()
        if (saved?.moved && saved.day !== scheduleDay(turn.date)) throw new Error('La fecha del turno ha cambiado. Vuelve a abrirlo.')
        const mine = tasks.filter(task => task.data()?.assignedTo === uid)
        if (mine.some(task => task.data().status !== 'pending')) {
          throw new Error('Ese turno ya está cerrado y no se puede mover.')
        }
        if (target !== turn.date) {
          for (const task of mine) tx.delete(task.ref)
        }
        tx.set(ref, {
          uid, kind: 'move', week, day: scheduleDay(target), moved: newDate !== null,
          baseDay: scheduleDay(turn.baseKey), updatedAt: serverTimestamp(),
        })
      })
      const label = format(new Date(`${target}T00:00:00`), "EEEE d 'de' MMMM", { locale: es })
      try {
        await sendSystemMessage(`🧹 ${userProfile.name || 'Alguien'} ${newDate ? 'ha movido' : 'ha dejado en su día habitual'} su turno de limpieza: ${label}.`)
      } catch { /* el aviso al chat es opcional */ }
    } catch (e) {
      setError('No se pudo mover el turno: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /** Marca un slot como limpiado. */
  async function markDone(slot) {
    if (!groupId || !userProfile || !slot.assignedTo) return
    setSubmitting(true)
    setError(null)
    try {
      const storedTask = tasksByKey[slot.taskKey]
      const existing = storedTask || slot.task
      await setDoc(taskRef(slot.taskKey), {
        date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo: slot.assignedTo,
        status: 'done',
        doneBy: userProfile.id,
        doneAt: serverTimestamp(),
        source: existing?.source || 'auto',
        checklistItems: checklistItemsForSlot({ ...slot, task: existing }, cleaningSettings),
        ...(storedTask ? {} : { createdAt: serverTimestamp() }),
      }, { merge: true })
      await recordActivity({
        ...activityBase(slot), type: 'done', actorId: userProfile.id,
        actorName: userProfile.name, assignedTo: slot.assignedTo,
      })
    } catch (e) {
      setError('Error al marcar como hecho: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Registra una limpieza en un día que no está en el calendario configurado
   * (ni día activo, ni dentro del rango desde startDate). Sirve para dos
   * casos: un día pasado ("hecha"/"no hecha", con su penalización si toca) o
   * un día futuro extra ("pendiente", alguien se apunta a limpiar aunque ese
   * día no tocara — para ir poco a poco o cubrir un hueco puntual).
   */
  async function addHistoricalCleaning(date, slotId, assignedTo, status) {
    if (!groupId || !userProfile || !assignedTo || !['done', 'missed', 'pending'].includes(status)) return
    const configuredZone = cleaningSettings.zones?.find(zone => zone.id === slotId)
    const slot = slotsForDate(date, { ...cleaningSettings, startDate: cleaningSettings.startDate || date }, groupMembers)
      .find(candidate => candidate.slotId === slotId)
      || (slotId === 'day'
        ? { slotId: 'day', zoneId: null, zoneLabel: 'Limpieza general', zoneIcon: '🧹' }
        : configuredZone && { slotId: configuredZone.id, zoneId: configuredZone.id, zoneLabel: configuredZone.label, zoneIcon: configuredZone.icon })
    if (!slot) throw new Error('No se ha encontrado esa tarea de limpieza.')

    const taskKey = taskKeyOf(date, slot.slotId)
    setSubmitting(true)
    setError(null)
    try {
      await setDoc(taskRef(taskKey), {
        date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo, status, source: status === 'pending' ? 'extra' : 'historical', createdAt: serverTimestamp(),
        checklistItems: checklistItemsForSlot(slot, cleaningSettings),
        ...(status === 'done'   ? { doneBy: userProfile.id, doneAt: serverTimestamp() } : {}),
        ...(status === 'missed' ? { missedAt: serverTimestamp() } : {}),
        ...(status === 'missed' ? { finePending: !!cleaningSettings.penalty?.fine } : {}),
      }, { merge: true })
      if (status === 'missed') {
        await applyMissedPenalty({ ...slot, taskKey, date, assignedTo }, assignedTo, 'historical_missed')
      } else {
        await recordActivity({
          taskKey, date, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          type: status === 'pending' ? 'extra_added' : 'historical_done', assignedTo,
          actorId: userProfile.id, actorName: userProfile.name,
        })
        if (status === 'pending' && assignedTo !== userProfile.id) {
          const target = groupMembers.find(m => m.id === assignedTo)
          if (target) await notifyCleaningAssigned(target, slot.zoneLabel, date)
        }
      }
    } catch (e) {
      setError('Error al añadir el día de limpieza: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /** Un miembro se apunta a un slot libre (modo manual). */
  async function claimSlot(slot) {
    if (!groupId || !userProfile) return
    setSubmitting(true)
    setError(null)
    try {
      await setDoc(taskRef(slot.taskKey), {
        date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo: userProfile.id,
        status: 'pending',
        source: 'signup',
        checklistItems: checklistItemsForSlot(slot, cleaningSettings),
        assignmentCleared: deleteField(),
        createdAt: serverTimestamp(),
      }, { merge: true })
      await recordActivity({
        ...activityBase(slot), type: 'claimed', actorId: userProfile.id,
        actorName: userProfile.name, assignedTo: userProfile.id,
      })
    } catch (e) {
      setError('Error al apuntarte: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /** Se apunta a la misma tarea cada semana dentro de un intervalo. */
  async function claimRecurring(slot, startDate, endDate) {
    if (!groupId || !userProfile || !startDate || !endDate || startDate > endDate) return
    const days = []
    const selectedWeekday = getISODay(new Date(`${slot.date}T00:00:00`))
    for (let date = new Date(`${startDate}T00:00:00`); date <= new Date(`${endDate}T00:00:00`); date = addDays(date, 1)) {
      const dateKey = dateStr(date)
      if (getISODay(date) === selectedWeekday && slotsForDate(dateKey, cleaningSettings, groupMembers).some(candidate => candidate.slotId === slot.slotId)) days.push(dateKey)
    }
    if (!days.length) throw new Error('No hay días de limpieza configurados en ese intervalo para esta tarea.')
    if (days.length > 180) throw new Error('El intervalo es demasiado largo. Elige un máximo de 180 días de limpieza.')
    const availableDays = days.filter(date => {
      const existing = tasksByKey[taskKeyOf(date, slot.slotId)]
      return !existing || (existing.status === 'pending' && (!existing.assignedTo || existing.assignedTo === userProfile.id))
    })
    if (!availableDays.length) throw new Error('Todas esas tareas ya están asignadas o cerradas.')

    setSubmitting(true)
    setError(null)
    try {
      const batch = writeBatch(db)
      availableDays.forEach(date => {
        const taskKey = taskKeyOf(date, slot.slotId)
        batch.set(taskRef(taskKey), {
          date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          assignedTo: userProfile.id, status: 'pending', source: 'recurring', assignmentCleared: deleteField(), createdAt: serverTimestamp(),
          checklistItems: checklistItemsForSlot({ ...slot, task: tasksByKey[taskKey] }, cleaningSettings),
        }, { merge: true })
        batch.set(doc(collection(db, 'groups', groupId, 'cleaningActivity')), {
          taskKey, date, zoneLabel: slot.zoneLabel, zoneId: slot.zoneId,
          type: 'recurring_claimed', actorId: userProfile.id, actorName: userProfile.name,
          assignedTo: userProfile.id, createdAt: serverTimestamp(),
        })
      })
      await batch.commit()
    } catch (e) {
      setError('Error al crear las asignaciones repetidas: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * El admin asigna (o reasigna) un slot a un miembro concreto — cualquier
   * modo, cualquier estado y cualquier fecha (pasada o futura), para poder
   * corregir días antiguos. Si el slot ya tenía un estado resuelto
   * (done/missed), lo conserva — solo corrige quién queda como responsable,
   * no borra el historial de si se hizo o no.
   */
  async function assignSlot(slot, targetUid) {
    if (!groupId) return
    setSubmitting(true)
    setError(null)
    try {
      const storedTask = tasksByKey[slot.taskKey]
      const existing = storedTask || slot.task
      const previousUid = existing?.assignedTo || slot.assignedTo
      await setDoc(taskRef(slot.taskKey), {
        date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo: targetUid,
        status: existing?.status || 'pending',
        source: existing?.source || 'admin',
        checklistItems: checklistItemsForSlot({ ...slot, task: existing }, cleaningSettings),
        assignmentCleared: deleteField(),
        ...(storedTask ? {} : { createdAt: serverTimestamp() }),
      }, { merge: true })
      if (existing?.status === 'missed') {
        const target = groupMembers.find(m => m.id === targetUid)
        const [fine, ...duplicates] = activeFinesForTask(fines, slot.taskKey)
        if (fine) {
          await updateDoc(doc(db, 'groups', groupId, 'fines', fine.id), {
            memberId: targetUid,
            memberName: target?.name || 'Alguien',
            ...(fine.policyVersion === 2 ? { turnKey: `${slot.date}_${targetUid}` } : {}),
            reassignedAt: serverTimestamp(),
            reassignedBy: userProfile?.id || null,
          })
          await updateDoc(taskRef(slot.taskKey), { fineId: fine.id })
          await Promise.all(duplicates.map(duplicate => updateDoc(doc(db, 'groups', groupId, 'fines', duplicate.id), {
            status: 'reversed',
            reversedAt: serverTimestamp(),
            reversedBy: userProfile?.id || null,
            reversedByName: userProfile?.name || 'Alguien',
          })))
        }
      }
      await recordActivity({
        ...activityBase(slot), type: previousUid === targetUid ? 'assigned' : 'reassigned',
        actorId: userProfile?.id || null, actorName: userProfile?.name || 'Admin',
        assignedTo: targetUid, previousAssignedTo: previousUid || null, status: existing?.status || 'pending',
      })
      const target = groupMembers.find(m => m.id === targetUid)
      if (target && (!existing || existing.status === 'pending')) {
        await notifyCleaningAssigned(target, slot.zoneLabel, slot.date)
      }
    } catch (e) {
      setError('Error al asignar: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /** Quita una asignación y devuelve la tarea a pendiente, incluso para fechas pasadas. */
  async function unassignSlot(slot) {
    if (!groupId) return
    setSubmitting(true)
    setError(null)
    try {
      const reset = {
        assignedTo: deleteField(), assignmentCleared: true, status: 'pending',
        doneBy: deleteField(), doneAt: deleteField(), missedAt: deleteField(),
      }
      if (tasksByKey[slot.taskKey]) {
        await updateDoc(taskRef(slot.taskKey), reset)
      } else {
        await setDoc(taskRef(slot.taskKey), {
          date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          source: 'admin', createdAt: serverTimestamp(), status: 'pending', assignmentCleared: true,
        })
      }
      await reverseTaskFines(slot.taskKey)
      await recordActivity({
        ...activityBase(slot), type: 'unassigned', actorId: userProfile?.id || null,
        actorName: userProfile?.name || 'Alguien', previousAssignedTo: slot.assignedTo,
      })
    } catch (e) {
      setError('Error al desasignar: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Marca (o desmarca) un ítem del checklist de una zona. Al completarse
   * todos los ítems, la zona pasa a 'done' sola en la misma transacción —
   * mismos campos/evento de actividad que markDone(), sin necesidad de un
   * botón "Hecho" aparte una vez el checklist está completo. runTransaction
   * evita que dos personas marcando casillas casi a la vez se pisen o que
   * la detección de "última casilla" falle por una carrera.
   */
  async function toggleChecklistItem(slot, itemId, checked) {
    if (!groupId || !userProfile || !slot.assignedTo) return
    setSubmitting(true)
    setError(null)
    try {
      const completed = await runTransaction(db, async tx => {
        const ref = taskRef(slot.taskKey)
        const snap = await tx.get(ref)
        const current = snap.exists() ? snap.data() : null
        if (['done', 'missed', 'justification_pending', 'excused'].includes(current?.status)) {
          throw new Error('Esta zona ya no está pendiente.')
        }

        const checklistItems = checklistItemsForSlot({ ...slot, task: current }, cleaningSettings)
        if (!checklistItems.some(item => item.id === itemId)) throw new Error('Este check ya no forma parte del turno. Actualiza el calendario.')
        const checklist = { ...(current?.checklist || {}) }
        checklist[itemId] = checked
          ? { checked: true, checkedBy: userProfile.id, checkedAt: serverTimestamp() }
          : { checked: false }
        const allChecked = checklistItems.length > 0 && checklistItems.every(item => checklist[item.id]?.checked)

        tx.set(ref, {
          date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          assignedTo: slot.assignedTo,
          source: current?.source || 'auto',
          status: current?.status || 'pending',
          checklist,
          checklistItems,
          ...(current ? {} : { createdAt: serverTimestamp() }),
          ...(allChecked ? { status: 'done', doneBy: userProfile.id, doneAt: serverTimestamp() } : {}),
        }, { merge: true })

        return allChecked
      })

      if (completed) {
        await recordActivity({
          ...activityBase(slot), type: 'done', actorId: userProfile.id,
          actorName: userProfile.name, assignedTo: slot.assignedTo,
        })
      }
    } catch (e) {
      setError('Error al marcar la tarea: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  async function applyMissedPenalty(slot, assignedUid, reason = 'missed') {
    const missedMember = groupMembers.find(m => m.id === assignedUid)
    const label = `${slot.zoneLabel} (${slot.date})`

    if (cleaningSettings.penalty?.fine) {
      // El historial persistido evita usar el estado previo del listener si
      // este mismo pase acaba de completar/multar otras tareas.
      const [tasksSnap, finesSnap] = await Promise.all([
        getDocs(collection(db, 'groups', groupId, 'cleaningTasks')),
        getDocs(collection(db, 'groups', groupId, 'fines')),
      ])
      const history = Object.fromEntries(tasksSnap.docs.map(d => {
        const task = d.data()
        return [taskKeyOf(task.date, task.slotId), task]
      }))
      const savedFines = finesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      const [existingFine, ...duplicates] = activeFinesForTask(savedFines, slot.taskKey)
      const fineRef = existingFine
        ? doc(db, 'groups', groupId, 'fines', existingFine.id)
        : doc(db, 'groups', groupId, 'fines', nextCleaningFineId(slot.taskKey, savedFines))

      if (existingFine) {
        await updateDoc(fineRef, {
          memberId: assignedUid,
          memberName: missedMember?.name || 'Alguien',
          ...(existingFine.policyVersion === 2 ? { turnKey: `${slot.date}_${assignedUid}` } : {}),
        })
      } else {
        await runTransaction(db, async tx => {
          const [fineSnap, taskSnap] = await Promise.all([tx.get(fineRef), tx.get(taskRef(slot.taskKey))])
          if (fineSnap.exists() && fineSnap.data().status !== 'reversed') return
          const currentTask = taskSnap.exists() ? taskSnap.data() : null
          if (!currentTask || currentTask.status !== 'missed' || currentTask.assignedTo !== assignedUid) return
          const breakdown = cleaningFineSnapshot(slot, assignedUid, cleaningSettings, groupMembers,
            { ...history, [slot.taskKey]: currentTask }, todayStr(), savedFines)
          if (!breakdown || breakdown.amount <= 0) {
            tx.update(taskRef(slot.taskKey), { finePending: false })
            return
          }
          tx.set(fineRef, {
            ...breakdown,
            memberId: assignedUid, memberName: missedMember?.name || 'Alguien',
            zoneLabel: slot.zoneLabel, date: slot.date,
            status: 'active', createdAt: serverTimestamp(),
          })
          tx.update(taskRef(slot.taskKey), { fineId: fineRef.id, finePending: false })
        })
      }
      if (existingFine) await updateDoc(taskRef(slot.taskKey), { fineId: fineRef.id, finePending: false })
      await Promise.all(duplicates.map(duplicate => updateDoc(doc(db, 'groups', groupId, 'fines', duplicate.id), {
        status: 'reversed',
        reversedAt: serverTimestamp(),
        reversedBy: userProfile?.id || null,
        reversedByName: userProfile?.name || 'Sistema',
      })))
    }

    await recordActivity({
      ...activityBase(slot), type: reason, assignedTo: assignedUid,
      actorId: userProfile?.id || null, actorName: userProfile?.name || 'Sistema',
    })
    if (cleaningSettings.penalty?.enabled) {
      await sendSystemMessage(`🧹 ${missedMember?.name || 'Alguien'} no marcó "${label}" como hecha.${cleaningSettings.penalty.fine ? ' Se aportó una multa al fondo común.' : ''}`)
      await notifyCleaningMissed(missedMember, label, groupMembers)
    }
  }

  async function handleMissed(slot, reason = 'missed') {
    const assignedUid = await runTransaction(db, async (tx) => {
      const ref  = taskRef(slot.taskKey)
      const snap = await tx.get(ref)
      const current = snap.exists() ? snap.data() : null
      if (current?.status === 'done' || current?.status === 'missed' || current?.status === 'excused') return null

      const resolvedUid = current?.assignedTo
        ?? autoAssignee(slot.date, slot.slotId, groupMembers, cleaningSettings)
      if (!resolvedUid) return null

      tx.set(ref, {
        date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo: resolvedUid,
        status: 'missed',
        source: current?.source || 'auto',
        missedAt: serverTimestamp(),
        finePending: !!cleaningSettings.penalty?.fine,
        checklistItems: checklistItemsForSlot({ ...slot, task: current }, cleaningSettings),
        ...(current ? {} : { createdAt: serverTimestamp() }),
      }, { merge: true })

      return resolvedUid
    })

    if (!assignedUid) return

    await applyMissedPenalty(slot, assignedUid, reason)
  }

  /** Presenta un justificante: todos los demás miembros deben validarlo. */
  async function submitJustification(slot, reason) {
    if (!groupId || !userProfile || !slot.assignedTo || !reason.trim()) return
    const requiredVoterIds = groupMembers.filter(member => member.id !== userProfile.id).map(member => member.id)
    setSubmitting(true)
    setError(null)
    try {
      await setDoc(taskRef(slot.taskKey), {
        date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
        assignedTo: slot.assignedTo, status: 'justification_pending', source: slot.task?.source || 'auto',
        checklistItems: checklistItemsForSlot(slot, cleaningSettings),
        fineId: deleteField(),
        justification: {
          reason: reason.trim(), submittedBy: userProfile.id, submittedByName: userProfile.name,
          requiredVoterIds, approvals: {}, deadline: dateStr(addDays(new Date(`${slot.date}T00:00:00`), 2)),
        },
        ...(slot.task ? {} : { createdAt: serverTimestamp() }),
      }, { merge: true })
      await reverseTaskFines(slot.taskKey)
      await recordActivity({
        ...activityBase(slot), type: 'justification_submitted', assignedTo: slot.assignedTo,
        actorId: userProfile.id, actorName: userProfile.name, reason: reason.trim(),
      })
      await sendSystemMessage(`🧾 ${userProfile.name} ha presentado un justificante para "${slot.zoneLabel}" del ${slot.date}. El resto del grupo debe validarlo.`)
      await notifyCleaningJustification(
        groupMembers.filter(member => requiredVoterIds.includes(member.id)),
        userProfile.name, slot.zoneLabel, slot.date
      )
    } catch (e) {
      setError('Error al enviar el justificante: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  async function voteJustification(slot, approved) {
    if (!groupId || !userProfile || !slot.task?.justification) return
    setSubmitting(true)
    setError(null)
    try {
      const outcome = await runTransaction(db, async tx => {
        const ref = taskRef(slot.taskKey)
        const snap = await tx.get(ref)
        const current = snap.data()
        const justification = current?.justification
        if (!justification || current.status !== 'justification_pending') throw new Error('El justificante ya no está pendiente.')
        if (justification.submittedBy === userProfile.id) throw new Error('No puedes votar tu propio justificante.')
        if (justification.approvals?.[userProfile.id] || justification.rejections?.[userProfile.id]) throw new Error('Ya has votado este justificante.')

        const voters = justification.requiredVoterIds || groupMembers.filter(m => m.id !== justification.submittedBy).map(m => m.id)
        if (!voters.includes(userProfile.id)) throw new Error('No formas parte de los revisores de este justificante.')
        const approvals = { ...(justification.approvals || {}), ...(approved ? { [userProfile.id]: userProfile.name } : {}) }
        const rejections = { ...(justification.rejections || {}), ...(!approved ? { [userProfile.id]: userProfile.name } : {}) }
        const patch = { 'justification.approvals': approvals, 'justification.rejections': rejections }
        if (!justification.requiredVoterIds) patch['justification.requiredVoterIds'] = voters
        if (!approved) {
          patch.status = 'missed'
          patch.finePending = !!cleaningSettings.penalty?.fine
        }
        if (approved && voters.every(uid => approvals[uid])) {
          patch.status = 'excused'
          patch.excusedAt = serverTimestamp()
        }
        tx.update(ref, patch)
        return approved && voters.every(uid => approvals[uid]) ? 'excused' : approved ? 'approved' : 'rejected'
      })
      await recordActivity({
        ...activityBase(slot), type: outcome === 'excused' ? 'justification_approved' : outcome === 'rejected' ? 'justification_rejected' : 'justification_vote',
        assignedTo: slot.assignedTo, actorId: userProfile.id, actorName: userProfile.name,
      })
      if (outcome === 'rejected') await applyMissedPenalty(slot, slot.assignedTo, 'justification_rejected')
      if (outcome === 'excused') await sendSystemMessage(`✅ El justificante de ${slot.task.justification.submittedByName} para "${slot.zoneLabel}" ha sido aprobado por todo el grupo.`)
    } catch (e) {
      setError('Error al votar el justificante: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Deshace un fallo marcado por error (ej. sí se limpió pero se olvidó
   * confirmarlo a tiempo): pasa el slot a 'done' y revierte la multa si la hubo.
   * La multa NO se borra — se marca como revertida, para que quede constancia
   * de ambas cosas en el registro y nadie pueda hacer trampas borrando el rastro.
   */
  async function undoMissed(slot) {
    if (!groupId || !userProfile || !slot.task) return
    setSubmitting(true)
    setError(null)
    try {
      await updateDoc(taskRef(slot.taskKey), {
        status: 'done',
        doneBy: userProfile.id,
        doneAt: serverTimestamp(),
        correctedAt: serverTimestamp(),
      })
      await recordActivity({
        ...activityBase(slot), type: 'missed_corrected', assignedTo: slot.assignedTo,
        actorId: userProfile.id, actorName: userProfile.name,
      })

      await reverseTaskFines(slot.taskKey)

      const member = groupMembers.find(m => m.id === slot.assignedTo)
      await sendSystemMessage(
        `🙏 ${userProfile.name} corrigió "${slot.zoneLabel}" del ${slot.date}: ${member?.name || 'la persona asignada'} sí había limpiado.` +
        (activeFinesForTask(fines, slot.taskKey).length ? ' Se revirtió la multa del fondo de multas.' : '')
      )
    } catch (e) {
      setError('Error al deshacer el fallo: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Pone en duda una tarea marcada como hecha (ej. alguien sospecha que
   * mintió). Solo el admin puede hacerlo. Vuelve a 'pending' — si el día ya
   * pasó, el siguiente runChecks() la marcará 'missed' con su penalización
   * normal. Deja rastro (disputedBy/disputedAt) y aviso en el chat.
   */
  async function disputeMark(slot) {
    if (!groupId || !userProfile || !slot.task) return
    setSubmitting(true)
    setError(null)
    try {
      await updateDoc(taskRef(slot.taskKey), {
        status: 'pending',
        doneBy: deleteField(),
        doneAt: deleteField(),
        disputedBy: userProfile.id,
        disputedByName: userProfile.name,
        disputedAt: serverTimestamp(),
      })
      await recordActivity({
        ...activityBase(slot), type: 'disputed', assignedTo: slot.assignedTo,
        actorId: userProfile.id, actorName: userProfile.name,
      })

      const member = groupMembers.find(m => m.id === slot.assignedTo)
      await sendSystemMessage(
        `🚩 ${userProfile.name} ha puesto en duda que ${member?.name || 'alguien'} limpiara "${slot.zoneLabel}" del ${slot.date}. Vuelve a quedar pendiente.`
      )
    } catch (e) {
      setError('Error al poner en duda: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  async function disputeChecks(slot, ids, reason) {
    if (!groupId || !userProfile) return false
    setSubmitting(true); setError(null)
    try {
      await disputeCleaningChecks(db, groupId, slot.taskKey, slot.assignedTo,
        checklistItemsForSlot(slot, cleaningSettings), ids, reason, userProfile)
      const daysLate = differenceInCalendarDays(new Date(`${todayStr()}T00:00:00`), new Date(`${slot.date}T00:00:00`))
      if (daysLate > Math.max(0, Number(cleaningSettings.graceDays) || 0)) await handleMissed(slot)
      // La tarea y su actividad ya quedaron guardadas incluso si falla el aviso.
      try { await sendSystemMessage(`🚩 ${userProfile.name} puso en duda ${ids.length} checks de ${slot.zoneLabel} del ${slot.date}: ${reason.trim()}. Los demás checks se conservan.`) }
      catch (cause) { console.warn('[cleaning] Revisión guardada; falló el aviso:', cause.message) }
      return true
    } catch (cause) { setError(cause.message); throw cause }
    finally { setSubmitting(false) }
  }

  async function reportChecks(slot, ids, reason) {
    if (!groupId || !userProfile) return false
    setSubmitting(true); setError(null)
    try {
      await reportCleaningChecks(db, groupId, slot.taskKey, slot.assignedTo,
        checklistItemsForSlot(slot, cleaningSettings), ids, reason, userProfile)
      return true
    } catch (cause) { setError(cause.message); throw cause }
    finally { setSubmitting(false) }
  }

  async function resolveCheckReview(reportId, accept, reason) {
    if (!groupId || !userProfile) return false
    setSubmitting(true); setError(null)
    try {
      const report = await resolveCleaningCheckReview(db, groupId, reportId, userProfile, accept, reason)
      const daysLate = differenceInCalendarDays(new Date(`${todayStr()}T00:00:00`), new Date(`${report.date}T00:00:00`))
      if (accept && daysLate > Math.max(0, Number(cleaningSettings.graceDays) || 0)) {
        await handleMissed({ ...report, taskKey: report.taskKey })
      }
      return true
    } catch (cause) { setError(cause.message); throw cause }
    finally { setSubmitting(false) }
  }

  /**
   * Deshace una zona ya marcada como hecha (por error, o para repetirla) —
   * a diferencia de disputeMark (solo admin, "creo que mintió"), esta la
   * puede usar también el propio asignado sobre su propia zona. Vuelve a
   * 'pending' y limpia el checklist entero para poder rehacerlo desde cero.
   */
  async function reopenSlot(slot) {
    if (!groupId || !userProfile || !slot.task) return
    setSubmitting(true)
    setError(null)
    try {
      await updateDoc(taskRef(slot.taskKey), {
        status: 'pending',
        doneBy: deleteField(),
        doneAt: deleteField(),
        checklist: deleteField(),
        reopenedBy: userProfile.id,
        reopenedByName: userProfile.name,
        reopenedAt: serverTimestamp(),
      })
      await recordActivity({
        ...activityBase(slot), type: 'reopened', assignedTo: slot.assignedTo,
        actorId: userProfile.id, actorName: userProfile.name,
      })
    } catch (e) {
      setError('Error al deshacer: ' + e.message)
      throw e
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Revisa el calendario reciente y:
   *  - marca como falladas las tareas pasadas que quedaron pendientes y aplica penalización
   *  - recuerda al usuario si hoy le toca algo
   *  - avisa al grupo si un hueco próximo (modo manual) sigue sin nadie apuntado
   * Pensado para ejecutarse una vez por sesión al cargar la app (sin cron server-side).
   */
  const runChecks = useCallback(async () => {
    if (personalScheduleEnabled(cleaningSettings) && !cleaningSettings.scheduleReady) return
    if (!groupId || !groupMembers.length || !userProfile) return

    const today = todayStr()
    const graceDays = Math.max(0, Number(cleaningSettings.graceDays) || 0)
    const days = includeOutstandingCheckDisputes(buildCalendarDays(
      cleaningSettings, groupMembers, tasksByKey,
      new Date(), CHECK_WINDOW_PAST, CHECK_WINDOW_NEXT
    ), cleaningSettings, groupMembers, tasksByKey, today)

    for (const day of days) {
      // Margen de gracia: días de retraso tolerados antes de contar como fallo
      // (ej. tarea del martes con margen 2 → se puede confirmar hasta el jueves)
      const daysLate = differenceInCalendarDays(new Date(`${today}T00:00:00`), new Date(`${day.date}T00:00:00`))
      for (const slot of day.slots) {
        if (daysLate > graceDays && slot.status === 'pending' && slot.assignedTo) {
          await handleMissed(slot)
        } else if (slot.status === 'missed' && slot.task?.finePending && cleaningSettings.penalty?.fine) {
          await applyMissedPenalty(slot, slot.assignedTo)
        } else if (
          slot.status === 'justification_pending' && slot.task?.justification?.deadline &&
          slot.task.justification.deadline < today
        ) {
          await handleMissed(slot, 'justification_expired')
        } else if (
          cleaningSettings.mode === 'manual' && day.date >= today &&
          slot.status === 'pending' && !slot.assignedTo
        ) {
          await notifyCleaningUnassigned(slot.zoneLabel, day.date, groupMembers)
        }
      }
    }
  }, [groupId, groupMembers, userProfile, cleaningSettings, cleaningTasks]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    tasksByKey,
    markDone, claimSlot, claimRecurring, addHistoricalCleaning, assignSlot, unassignSlot, undoMissed, disputeMark,
    reopenSlot, submitJustification, voteJustification, toggleChecklistItem, disputeChecks, reportChecks, resolveCheckReview, checkReviews,
    runChecks,
    updateCleaningSettings,
    myUpcomingTurns, setMyPreferredDay, moveMyTurn,
    submitting, error, setError,
  }
}

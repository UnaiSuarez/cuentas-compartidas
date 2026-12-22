/**
 * Función serverless (Vercel) — vigilante diario, disparado por un cron
 * EXTERNO (cron-job.org, una vez al día — ver CLAUDE.md). No usa Vercel Cron
 * a propósito: 1 sola ejecución/día en el plan gratis, y es por cuenta, no
 * por proyecto — se reserva para otro proyecto del usuario.
 *
 * Hace, por cada grupo, una vez al día, aunque nadie abra la app:
 *
 *   1. Limpieza (solo si el grupo la tiene configurada): detecta fallos y
 *      aplica multas — el mismo trabajo que hoy solo hacía runChecks() en
 *      el navegador (100% reactivo). Se replica esa misma lógica
 *      (handleMissed/applyMissedPenalty de useCleaning.js) server-side, con
 *      las mismas escrituras exactas, autorizadas por reglas de Firestore
 *      muy acotadas (ver isServiceAccount() en firestore.rules).
 *
 *   2. Gastos/ingresos fijos (independiente de limpieza): genera la
 *      transacción de cada plantilla recurrente que venza hoy
 *      (group.recurringTransactions), de forma idempotente (nunca duplica
 *      aunque el cron se ejecute dos veces el mismo día), y lo anuncia en
 *      el chat del grupo.
 *
 *   3. Saldo extremo (independiente de limpieza): mismo umbral/mensaje que
 *      checkBalancesAndNotify() en pushNotifications.js, calculado con el
 *      mismo motor (calculateBalances) sobre el historial completo.
 *
 *   4. Resumen personal a cada miembro combinando 2 y 3 con lo de limpieza:
 *      qué tiene pendiente hoy/mañana, margen de gracia con días restantes,
 *      multa recién puesta, saldo extremo, o su próximo turno si cae dentro
 *      de NEXT_TURN_HORIZON_DAYS días — todo en un único aviso, no varios.
 *
 *   5. Modo manual de limpieza: aviso a TODO el grupo si un turno de
 *      hoy/mañana sigue sin nadie apuntado.
 *
 * Requiere una sesión "de servicio": una cuenta de Firebase Auth dedicada
 * (CRON_SERVICE_EMAIL/CRON_SERVICE_PASSWORD), con permisos ACOTADOS en
 * firestore.rules (isServiceAccount()) — lectura de perfiles/tareas/multas/
 * transacciones, y escritura muy estrecha (marcar 'missed', crear la multa,
 * crear una transacción recurrente con forma exacta, publicar avisos de
 * sistema en el chat) — nunca una Firebase Admin service account con
 * acceso total.
 *
 * Variables de entorno requeridas:
 *   CRON_SECRET                          — cron-job.org lo manda como query
 *                                           param (?secret=...)
 *   CRON_SERVICE_EMAIL / CRON_SERVICE_PASSWORD — login de la cuenta de servicio
 *   VITE_FIREBASE_*                      — las mismas que ya usa el cliente
 *   (el envío real reutiliza /api/send-push y /api/send-telegram, que ya
 *   tienen sus propias variables VAPID / TELEGRAM_BOT_TOKEN)
 */

import { initializeApp, getApps } from 'firebase/app'
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import {
  getFirestore, collection, getDocs,
  doc, getDoc, setDoc, addDoc, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore'
import { addDays, format, differenceInCalendarDays } from 'date-fns'
import { defaultCleaningSettings, buildCalendarDays, taskKeyOf, includeOutstandingCheckDisputes } from '../src/utils/calculateCleaningRotation.js'
import { activeFinesForTask, activeUniqueFines, nextCleaningFineId } from '../src/utils/cleaningFines.js'
import { defaultRecurringTransactions, recurringTxKeyOf } from '../src/utils/recurringTransactions.js'
import { calculateBalances } from '../src/utils/calculateSettlement.js'
import { cleaningFineSnapshot, checklistItemsForSlot } from '../src/utils/cleaningPenalty.js'
import { attachApprovedRecoveries } from '../src/utils/cleaningRecovery.js'
import { attachCleaningRewards } from '../src/utils/cleaningRewards.js'
import { syncStreakRewards } from '../src/utils/cleaningRewardActions.js'
import { readCleaningSchedule } from '../src/utils/cleaningSchedule.js'

const firebaseConfig = {
  apiKey:            process.env.VITE_FIREBASE_API_KEY,
  authDomain:        process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             process.env.VITE_FIREBASE_APP_ID,
}

function firebaseAppOnce() {
  return getApps()[0] || initializeApp(firebaseConfig)
}

const SITE_URL = 'https://cuentas-compartidas.vercel.app'
const CHECK_WINDOW_PAST      = 14 // días hacia atrás a revisar en busca de fallos (igual que runChecks())
const HORIZON_FORWARD        = 45 // días hacia delante, para poder calcular "tu próximo turno"
const NEXT_TURN_HORIZON_DAYS = 3  // solo se avisa del próximo turno si cae dentro de este margen

/** Manda un mismo aviso a un miembro por Web Push y/o Telegram, lo que tenga configurado. */
async function sendReminder(idToken, member, title, body) {
  const jobs = []
  if (member.webPushSubscription) {
    jobs.push(fetch(`${SITE_URL}/api/send-push`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body:    JSON.stringify({ subscriptions: [member.webPushSubscription], title, body, data: { screen: 'limpieza' } }),
    }).catch(() => {}))
  }
  if (member.telegramChatId != null) {
    jobs.push(fetch(`${SITE_URL}/api/send-telegram`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body:    JSON.stringify({ chatIds: [member.telegramChatId], title, body }),
    }).catch(() => {}))
  }
  await Promise.all(jobs)
}

async function loadMembers(db, memberIds) {
  const members = await Promise.all(memberIds.map(async uid => {
    const snap = await getDoc(doc(db, 'users', uid))
    return snap.exists() ? { id: uid, ...snap.data() } : null
  }))
  return members.filter(Boolean)
}

/** Horario personal de limpieza (día preferido / cambios puntuales), un doc por miembro. */
async function loadSchedule(db, groupId) {
  const snap = await getDocs(collection(db, 'groups', groupId, 'cleaningSchedule'))
  return readCleaningSchedule(snap.docs.map(d => ({ ...d.data(), id: d.id })))
}

/** Historial completo: una racha puede empezar antes de la ventana de detección. */
async function loadTasks(db, groupId) {
  const snap = await getDocs(collection(db, 'groups', groupId, 'cleaningTasks'))
  const map = {}
  snap.forEach(d => { map[taskKeyOf(d.data().date, d.data().slotId)] = d.data() })
  return map
}

async function postSystemMessage(db, groupId, text) {
  await addDoc(collection(db, 'groups', groupId, 'messages'), {
    type: 'system', text, sender: 'system', senderName: 'Sistema', readBy: [], createdAt: serverTimestamp(),
  })
}

/**
 * Genera (idempotentemente) las transacciones cuyas plantillas recurrentes
 * vencen hoy — mismo id determinista por plantilla+mes que ya usan las
 * multas por taskKey: si el cron se ejecuta dos veces el mismo día, la
 * segunda pasada no crea nada nuevo (getDoc lo comprueba antes de escribir;
 * si dos ejecuciones se solapan justo ahí, la propia regla de Firestore
 * — solo permite 'create', nunca 'update' — rechaza la segunda con
 * permission-denied, que aquí se traga como "ya la creó la otra pasada").
 * Solo manda un mensaje de sistema al chat — nunca un push, un recibo fijo
 * rutinario no debería interrumpir a nadie.
 */
async function generateRecurringForGroup(db, groupId, group, now) {
  const templates = group.recurringTransactions || defaultRecurringTransactions()
  const dayOfMonth = now.getDate()
  const due = templates.filter(t => t.active && Number(t.dayOfMonth) === dayOfMonth)

  for (const tpl of due) {
    const yyyyMM = format(now, 'yyyy-MM')
    const ref    = doc(db, 'groups', groupId, 'transactions', recurringTxKeyOf(tpl.id, yyyyMM))
    const existing = await getDoc(ref)
    if (existing.exists()) continue // ya generada este mes

    const categoryLabel = (group.categories || []).find(c => c.id === tpl.category)?.label || tpl.category || 'Otros'

    try {
      await setDoc(ref, {
        type: tpl.type, paymentMode: tpl.paymentMode || 'individual', amount: Number(tpl.amount),
        category: tpl.category || 'other', categoryLabel,
        description: tpl.label || '', paidBy: tpl.paidBy, splitAmong: tpl.splitAmong || [],
        date: Timestamp.fromDate(now), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        createdBy: tpl.createdBy || '', source: 'recurring', recurringId: tpl.id,
      })
      const verb = tpl.type === 'income' ? 'Ingreso recurrente añadido' : 'Gasto recurrente añadido'
      await postSystemMessage(db, groupId,
        `🔁 ${verb}: "${tpl.label}" — ${Number(tpl.amount).toFixed(2)}€${categoryLabel ? ` (${categoryLabel})` : ''}.`)
    } catch (e) {
      if (e.code !== 'permission-denied') throw e
    }
  }
}

/** Mismo umbral/texto que checkBalancesAndNotify() en pushNotifications.js. */
function balanceAlertFor(bal) {
  if (bal < -50) return { title: '😵 Avatar en coma financiero', line: `Debes ${Math.abs(Math.round(bal))}€ al grupo. ¡Ingresa algo y resucítalo!` }
  if (bal > 100) return { title: '🤑 ¡Estás forrado!', line: `Tienes ${Math.round(bal)}€ a favor. ¡Bien jugado, tacaño!` }
  return null
}

/** Variante group-wide de sendReminder — manda el mismo aviso a todos los miembros. */
async function sendReminderToGroup(idToken, members, title, body) {
  await Promise.all(members.map(m => sendReminder(idToken, m, title, body)))
}

/**
 * Detecta fallos en la ventana pasada (igual que runChecks()/handleMissed()
 * en useCleaning.js) y aplica la multa correspondiente si procede. Muta
 * `tasksByKey` en memoria para que el resto de este mismo pase ya vea el
 * estado actualizado. Devuelve la lista de multas recién creadas.
 */
async function detectMissedForGroup(db, groupId, settings, members, tasksByKey, fines, todayKey) {
  const graceDays = Math.max(0, Number(settings.graceDays) || 0)
  const days = includeOutstandingCheckDisputes(buildCalendarDays(settings, members, tasksByKey, new Date(`${todayKey}T00:00:00`), CHECK_WINDOW_PAST, 0), settings, members, tasksByKey, todayKey)
  const newlyFined = []

  for (const day of days) {
    const daysLate = differenceInCalendarDays(new Date(`${todayKey}T00:00:00`), new Date(`${day.date}T00:00:00`))
    for (const slot of day.slots) {
      const overdue = daysLate > graceDays && slot.status === 'pending' && slot.assignedTo
      const expiredJustification = slot.status === 'justification_pending'
        && slot.task?.justification?.deadline && slot.task.justification.deadline < todayKey
      const retryFine = slot.status === 'missed' && slot.task?.finePending && settings.penalty?.fine
      if (!overdue && !expiredJustification && !retryFine) continue

      const ref = doc(db, 'groups', groupId, 'cleaningTasks', slot.taskKey)
      const missedTask = await runTransaction(db, async tx => {
        const snap = await tx.get(ref)
        const current = snap.exists() ? snap.data() : null
        if (current?.status === 'missed') return current.finePending ? current : false
        if (['done', 'excused'].includes(current?.status)) return false
        const patch = {
          date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          assignedTo: slot.assignedTo, status: 'missed', source: current?.source || 'auto',
          missedAt: serverTimestamp(),
          checklistItems: checklistItemsForSlot({ ...slot, task: current }, settings),
          finePending: !!settings.penalty?.fine,
          ...(current ? {} : { createdAt: serverTimestamp() }),
        }
        tx.set(ref, patch, { merge: true })
        return { ...current, ...patch }
      })
      if (!missedTask) continue

      tasksByKey[slot.taskKey] = missedTask
      const member = members.find(m => m.id === slot.assignedTo)

      if (settings.penalty?.fine) {
        const [existingFine] = activeFinesForTask(fines, slot.taskKey)
        if (!existingFine) {
          const fineRef = doc(db, 'groups', groupId, 'fines', nextCleaningFineId(slot.taskKey, fines))
          const breakdown = cleaningFineSnapshot(slot, slot.assignedTo, settings, members, tasksByKey, todayKey, fines)
          if (!breakdown || breakdown.amount <= 0) {
            await runTransaction(db, async tx => {
              const task = await tx.get(ref)
              if (task.exists() && task.data().status === 'missed') tx.update(ref, { finePending: false })
            })
            continue
          }
          const fine = {
            ...breakdown,
            memberId: slot.assignedTo, memberName: member?.name || 'Alguien',
            zoneLabel: slot.zoneLabel, date: slot.date,
            status: 'active', createdAt: serverTimestamp(),
          }
          const savedFine = await runTransaction(db, async tx => {
            const existing = await tx.get(fineRef)
            const task = await tx.get(ref)
            if (!task.exists() || task.data().status !== 'missed' || task.data().assignedTo !== slot.assignedTo) return null
            if (existing.exists()) {
              tx.update(ref, { fineId: fineRef.id, finePending: false })
              return existing.data()
            }
            tx.set(fineRef, fine)
            tx.update(ref, { fineId: fineRef.id, finePending: false })
            return fine
          })
          if (!savedFine) continue
          // El saldo de este mismo pase también debe incluir la multa recién guardada.
          fines.push({ id: fineRef.id, ...savedFine })
          newlyFined.push({ memberId: slot.assignedTo, memberName: member?.name, amount: savedFine.amount, zoneLabel: slot.zoneLabel, date: slot.date })
        } else {
          await runTransaction(db, async tx => {
            const task = await tx.get(ref)
            if (task.exists() && task.data().status === 'missed') tx.update(ref, { fineId: existingFine.id, finePending: false })
          })
        }
      }

      if (settings.penalty?.enabled) {
        await postSystemMessage(db, groupId,
          `🧹 ${member?.name || 'Alguien'} no marcó "${slot.zoneLabel} (${slot.date})" como hecha.${settings.penalty.fine ? ' Se aportó una multa al fondo común.' : ''}`)
      }
    }
  }

  return newlyFined
}

/** Slots pendientes de días pasados aún dentro del margen de gracia, por miembro. */
function computeGraceByMember(allDays, todayKey, graceDays) {
  const byMember = {}
  for (const day of allDays) {
    if (day.date >= todayKey) continue
    const daysLate = differenceInCalendarDays(new Date(`${todayKey}T00:00:00`), new Date(`${day.date}T00:00:00`))
    if (daysLate <= 0 || daysLate > graceDays) continue
    for (const slot of day.slots) {
      if (slot.status !== 'pending' || !slot.assignedTo) continue
      if (!byMember[slot.assignedTo]) byMember[slot.assignedTo] = []
      byMember[slot.assignedTo].push({ slot, daysLeft: graceDays - daysLate })
    }
  }
  return byMember
}

/** Primer slot futuro (hoy inclusive) pendiente asignado a ese miembro. */
function findNextSlotForMember(allDays, memberId, todayKey) {
  for (const day of allDays) {
    if (day.date < todayKey) continue
    const slot = day.slots.find(s => s.assignedTo === memberId && s.status === 'pending')
    if (slot) return slot
  }
  return null
}

/** Compone el resumen personal de un miembro; null si no hay nada que avisarle hoy. */
function buildDigest(member, { allDays, todayKey, tomorrowKey, graceByMember, newlyFinedByMember, balances }) {
  const mine = s => s.assignedTo === member.id
  const todaySlots    = (allDays.find(d => d.date === todayKey)?.slots || []).filter(mine)
  const tomorrowSlots = (allDays.find(d => d.date === tomorrowKey)?.slots || []).filter(mine)
  const graceSlots    = graceByMember[member.id] || []
  const newFines      = newlyFinedByMember[member.id] || []
  const balanceAlert  = balanceAlertFor(balances?.[member.id] ?? 0)

  let nextSlot = null
  if (!todaySlots.length && !tomorrowSlots.length) {
    const found = findNextSlotForMember(allDays, member.id, todayKey)
    if (found) {
      const daysAhead = differenceInCalendarDays(new Date(`${found.date}T00:00:00`), new Date(`${todayKey}T00:00:00`))
      if (daysAhead > 0 && daysAhead <= NEXT_TURN_HORIZON_DAYS) nextSlot = found
    }
  }

  if (!todaySlots.length && !tomorrowSlots.length && !graceSlots.length && !newFines.length && !nextSlot && !balanceAlert) return null

  const title = todaySlots.length ? '🧹 Hoy te toca limpiar'
    : tomorrowSlots.length ? '📅 Mañana te toca limpiar'
    : newFines.length ? '⚠️ Multa de limpieza'
    : graceSlots.length ? '⏳ Limpieza pendiente'
    : balanceAlert ? balanceAlert.title
    : '🗓️ Tu próximo turno de limpieza'

  const parts = []
  if (todaySlots.length)    parts.push(`Hoy: ${todaySlots.map(s => s.zoneLabel).join(', ')}.`)
  if (tomorrowSlots.length) parts.push(`Mañana: ${tomorrowSlots.map(s => s.zoneLabel).join(', ')}.`)
  graceSlots.forEach(g => parts.push(`${g.slot.zoneLabel} del ${g.slot.date} sigue pendiente — te quedan ${g.daysLeft} día(s) de margen.`))
  newFines.forEach(f => parts.push(`Se te ha multado por no limpiar "${f.zoneLabel}" del ${f.date} (${f.amount}€).`))
  if (balanceAlert) parts.push(balanceAlert.line)
  if (nextSlot) parts.push(`Tu próximo turno: ${nextSlot.zoneLabel} el ${nextSlot.date}.`)

  return { title, body: parts.join(' ') }
}

export default async function handler(req, res) {
  const secret = req.query?.secret
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    res.status(401).json({ error: 'No autorizado' })
    return
  }

  const email    = process.env.CRON_SERVICE_EMAIL
  const password = process.env.CRON_SERVICE_PASSWORD
  if (!email || !password) {
    res.status(500).json({ error: 'Cuenta de servicio no configurada' })
    return
  }

  const app = firebaseAppOnce()
  const db  = getFirestore(app)

  let idToken
  try {
    const cred = await signInWithEmailAndPassword(getAuth(app), email, password)
    idToken = await cred.user.getIdToken()
  } catch (e) {
    res.status(500).json({ error: 'Fallo al iniciar sesión de servicio', message: e.message })
    return
  }

  const now         = new Date()
  const todayKey    = format(now, 'yyyy-MM-dd')
  const tomorrowKey = format(addDays(now, 1), 'yyyy-MM-dd')

  let notified = 0
  let missedDetected = 0
  const errors = []
  const groupsSnap = await getDocs(collection(db, 'groups'))

  for (const groupDoc of groupsSnap.docs) {
    const groupId = groupDoc.id
    try {
      const group = groupDoc.data()

      // Miembros y multas hacen falta siempre (limpieza, saldo, o ambos) —
      // ya no dependen de que el grupo tenga Limpieza configurada.
      const members = await loadMembers(db, group.memberIds || [])
      if (!members.length) continue

      const finesSnap = await getDocs(collection(db, 'groups', groupId, 'fines'))
      const fines     = finesSnap.docs.map(d => ({ id: d.id, ...d.data() }))

      // ── Limpieza: solo si el grupo la tiene configurada. El "continue" de
      // antes saltaba TODO el grupo (incluido saldo/recurrentes, que son
      // independientes) — ahora solo se salta esta parte.
      const settings   = { ...defaultCleaningSettings(), ...(group.cleaningSettings || {}), schedule: await loadSchedule(db, groupId) }
      const cleaningOn = !!(settings.activeDays?.length && settings.startDate)
      let allDays = [], graceByMember = {}, newlyFinedByMember = {}

      const tasksByKey = await loadTasks(db, groupId)
      const hasCheckDisputes = Object.values(tasksByKey).some(task => task.checkDispute
        && (task.status === 'pending' || (task.status === 'missed' && task.finePending)))
      if (cleaningOn || hasCheckDisputes) {
        const newlyFined = await detectMissedForGroup(db, groupId, settings, members, tasksByKey, fines, todayKey)
        missedDetected += newlyFined.length

        allDays = buildCalendarDays(settings, members, tasksByKey, now, CHECK_WINDOW_PAST, HORIZON_FORWARD)
        graceByMember = computeGraceByMember(allDays, todayKey, Math.max(0, Number(settings.graceDays) || 0))
        newlyFined.forEach(f => {
          if (!newlyFinedByMember[f.memberId]) newlyFinedByMember[f.memberId] = []
          newlyFinedByMember[f.memberId].push(f)
        })
      }

      // ── Gastos/ingresos fijos (independiente de limpieza) ──
      await generateRecurringForGroup(db, groupId, group, now)

      // ── Saldo (independiente de limpieza) — historial completo, igual
      // que hace el cliente, para que el cálculo sea correcto ──
      const txSnap          = await getDocs(collection(db, 'groups', groupId, 'transactions'))
      const allTransactions = txSnap.docs.map(d => d.data())
      const recoveriesSnap = await getDocs(collection(db, 'groups', groupId, 'cleaningRecoveries'))
      const recoveries = recoveriesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
      await syncStreakRewards(db, groupId, members, todayKey, { id: 'system', name: 'Sistema' }, true)
      const rewardSnap = await getDocs(collection(db, 'groups', groupId, 'cleaningRewards'))
      const tasksForRewards = await loadTasks(db, groupId)
      const balances = calculateBalances(allTransactions, members, activeUniqueFines(attachCleaningRewards(attachApprovedRecoveries(fines, recoveries), rewardSnap.docs.map(d => ({ id: d.id, ...d.data() })), Object.values(tasksForRewards))))

      // ── Resumen por persona (limpieza + saldo, un único aviso) ──
      for (const member of members) {
        const digest = buildDigest(member, { allDays, todayKey, tomorrowKey, graceByMember, newlyFinedByMember, balances })
        if (!digest) continue
        await sendReminder(idToken, member, digest.title, digest.body)
        notified++
      }

      // ── Hueco de limpieza sin cubrir hoy/mañana, modo manual (todo el grupo) ──
      if (cleaningOn && settings.mode === 'manual') {
        const gaps = []
        for (const day of allDays) {
          if (day.date !== todayKey && day.date !== tomorrowKey) continue
          for (const slot of day.slots) {
            if (slot.status === 'pending' && !slot.assignedTo) gaps.push({ zoneLabel: slot.zoneLabel, date: day.date })
          }
        }
        if (gaps.length) {
          const list = gaps.map(g => `"${g.zoneLabel}" (${g.date})`).join(', ')
          await sendReminderToGroup(idToken, members, '📅 Falta gente por apuntarse',
            `Nadie se ha apuntado a: ${list}. ¡Apúntate antes de que llegue el día!`)
        }
      }
    } catch (e) {
      errors.push({ groupId, message: e.message })
    }
  }

  res.status(200).json({ ok: true, notified, missedDetected, groupsChecked: groupsSnap.size, errors })
}

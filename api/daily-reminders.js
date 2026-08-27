/**
 * Función serverless (Vercel) — recordatorio diario de limpieza, disparado
 * por un cron EXTERNO (cron-job.org, una vez al día — ver CLAUDE.md). No usa
 * Vercel Cron a propósito: 1 sola ejecución/día en el plan gratis, y es por
 * cuenta, no por proyecto — se reserva para otro proyecto del usuario.
 *
 * Hace dos cosas por cada grupo, una vez al día, aunque nadie abra la app:
 *
 *   1. Detecta fallos y aplica multas — el mismo trabajo que hoy solo hacía
 *      runChecks() en el navegador (100% reactivo, dependía de que alguien
 *      tuviera la app abierta). Aquí se replica esa misma lógica
 *      (handleMissed/applyMissedPenalty de useCleaning.js) server-side, con
 *      las mismas escrituras exactas, autorizadas por reglas de Firestore
 *      muy acotadas (ver isServiceAccount() en firestore.rules).
 *
 *   2. Manda un resumen personal a cada miembro: qué tiene pendiente hoy o
 *      mañana, si algo suyo sigue dentro del margen de gracia (y cuántos
 *      días le quedan), si se le acaba de multar, o — si no hay nada de lo
 *      anterior — cuándo es su próximo turno (solo si cae en los próximos
 *      NEXT_TURN_HORIZON_DAYS días, para no avisar todos los días a quien le
 *      toca dentro de tres semanas).
 *
 * Requiere una sesión "de servicio": una cuenta de Firebase Auth dedicada
 * (CRON_SERVICE_EMAIL/CRON_SERVICE_PASSWORD), con permisos ACOTADOS en
 * firestore.rules (isServiceAccount()) — lectura de perfiles/tareas/multas,
 * y escritura muy estrecha (marcar 'missed', crear la multa, publicar el
 * aviso de sistema en el chat) — nunca una Firebase Admin service account
 * con acceso total.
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
  getFirestore, collection, getDocs, query, where,
  doc, getDoc, setDoc, updateDoc, addDoc, runTransaction, serverTimestamp,
} from 'firebase/firestore'
import { addDays, format, differenceInCalendarDays } from 'date-fns'
import { defaultCleaningSettings, buildCalendarDays, taskKeyOf } from '../src/utils/calculateCleaningRotation.js'
import { activeFinesForTask } from '../src/utils/cleaningFines.js'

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

/** Todas las tareas guardadas de un grupo en un rango de fechas, indexadas por taskKey. Una sola query de rango. */
async function loadTasksInWindow(db, groupId, fromKey, toKey) {
  const snap = await getDocs(query(
    collection(db, 'groups', groupId, 'cleaningTasks'),
    where('date', '>=', fromKey), where('date', '<=', toKey),
  ))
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
 * Detecta fallos en la ventana pasada (igual que runChecks()/handleMissed()
 * en useCleaning.js) y aplica la multa correspondiente si procede. Muta
 * `tasksByKey` en memoria para que el resto de este mismo pase ya vea el
 * estado actualizado. Devuelve la lista de multas recién creadas.
 */
async function detectMissedForGroup(db, groupId, settings, members, tasksByKey, fines, todayKey) {
  const graceDays = Math.max(0, Number(settings.graceDays) || 0)
  const days = buildCalendarDays(settings, members, tasksByKey, new Date(`${todayKey}T00:00:00`), CHECK_WINDOW_PAST, 0)
  const newlyFined = []

  for (const day of days) {
    const daysLate = differenceInCalendarDays(new Date(`${todayKey}T00:00:00`), new Date(`${day.date}T00:00:00`))
    for (const slot of day.slots) {
      const overdue = daysLate > graceDays && slot.status === 'pending' && slot.assignedTo
      const expiredJustification = slot.status === 'justification_pending'
        && slot.task?.justification?.deadline && slot.task.justification.deadline < todayKey
      if (!overdue && !expiredJustification) continue

      const ref = doc(db, 'groups', groupId, 'cleaningTasks', slot.taskKey)
      const wasMarked = await runTransaction(db, async tx => {
        const snap = await tx.get(ref)
        const current = snap.exists() ? snap.data() : null
        if (['done', 'missed', 'excused'].includes(current?.status)) return false
        tx.set(ref, {
          date: slot.date, slotId: slot.slotId, zoneId: slot.zoneId, zoneLabel: slot.zoneLabel,
          assignedTo: slot.assignedTo, status: 'missed', source: current?.source || 'auto',
          missedAt: serverTimestamp(),
          ...(current ? {} : { createdAt: serverTimestamp() }),
        }, { merge: true })
        return true
      })
      if (!wasMarked) continue

      tasksByKey[slot.taskKey] = { ...(tasksByKey[slot.taskKey] || {}), status: 'missed' }
      const member = members.find(m => m.id === slot.assignedTo)

      if (settings.penalty?.fine) {
        const [existingFine] = activeFinesForTask(fines, slot.taskKey)
        if (!existingFine) {
          const fineRef = doc(db, 'groups', groupId, 'fines', slot.taskKey)
          const amount = Number(settings.penalty.fineAmount) || 0
          await setDoc(fineRef, {
            memberId: slot.assignedTo, memberName: member?.name || 'Alguien',
            amount, zoneLabel: slot.zoneLabel, date: slot.date, taskKey: slot.taskKey,
            status: 'active', createdAt: serverTimestamp(),
          })
          await updateDoc(ref, { fineId: fineRef.id })
          newlyFined.push({ memberId: slot.assignedTo, memberName: member?.name, amount, zoneLabel: slot.zoneLabel, date: slot.date })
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
function buildDigest(member, { allDays, todayKey, tomorrowKey, graceByMember, newlyFinedByMember }) {
  const mine = s => s.assignedTo === member.id
  const todaySlots    = (allDays.find(d => d.date === todayKey)?.slots || []).filter(mine)
  const tomorrowSlots = (allDays.find(d => d.date === tomorrowKey)?.slots || []).filter(mine)
  const graceSlots    = graceByMember[member.id] || []
  const newFines      = newlyFinedByMember[member.id] || []

  let nextSlot = null
  if (!todaySlots.length && !tomorrowSlots.length) {
    const found = findNextSlotForMember(allDays, member.id, todayKey)
    if (found) {
      const daysAhead = differenceInCalendarDays(new Date(`${found.date}T00:00:00`), new Date(`${todayKey}T00:00:00`))
      if (daysAhead > 0 && daysAhead <= NEXT_TURN_HORIZON_DAYS) nextSlot = found
    }
  }

  if (!todaySlots.length && !tomorrowSlots.length && !graceSlots.length && !newFines.length && !nextSlot) return null

  const title = todaySlots.length ? '🧹 Hoy te toca limpiar'
    : tomorrowSlots.length ? '📅 Mañana te toca limpiar'
    : newFines.length ? '⚠️ Multa de limpieza'
    : graceSlots.length ? '⏳ Limpieza pendiente'
    : '🗓️ Tu próximo turno de limpieza'

  const parts = []
  if (todaySlots.length)    parts.push(`Hoy: ${todaySlots.map(s => s.zoneLabel).join(', ')}.`)
  if (tomorrowSlots.length) parts.push(`Mañana: ${tomorrowSlots.map(s => s.zoneLabel).join(', ')}.`)
  graceSlots.forEach(g => parts.push(`${g.slot.zoneLabel} del ${g.slot.date} sigue pendiente — te quedan ${g.daysLeft} día(s) de margen.`))
  newFines.forEach(f => parts.push(`Se te ha multado por no limpiar "${f.zoneLabel}" del ${f.date} (${f.amount}€).`))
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
  const fromKey     = format(addDays(now, -CHECK_WINDOW_PAST), 'yyyy-MM-dd')
  const toKey       = format(addDays(now, HORIZON_FORWARD), 'yyyy-MM-dd')

  let notified = 0
  let missedDetected = 0
  const errors = []
  const groupsSnap = await getDocs(collection(db, 'groups'))

  for (const groupDoc of groupsSnap.docs) {
    const groupId = groupDoc.id
    try {
      const group    = groupDoc.data()
      const settings = { ...defaultCleaningSettings(), ...(group.cleaningSettings || {}) }
      if (!settings.activeDays?.length || !settings.startDate) continue

      const members = await loadMembers(db, group.memberIds || [])
      if (!members.length) continue

      const tasksByKey = await loadTasksInWindow(db, groupId, fromKey, toKey)
      const finesSnap  = await getDocs(collection(db, 'groups', groupId, 'fines'))
      const fines      = finesSnap.docs.map(d => ({ id: d.id, ...d.data() }))

      const newlyFined = await detectMissedForGroup(db, groupId, settings, members, tasksByKey, fines, todayKey)
      missedDetected += newlyFined.length

      const allDays = buildCalendarDays(settings, members, tasksByKey, now, CHECK_WINDOW_PAST, HORIZON_FORWARD)
      const graceByMember = computeGraceByMember(allDays, todayKey, Math.max(0, Number(settings.graceDays) || 0))
      const newlyFinedByMember = {}
      newlyFined.forEach(f => {
        if (!newlyFinedByMember[f.memberId]) newlyFinedByMember[f.memberId] = []
        newlyFinedByMember[f.memberId].push(f)
      })

      for (const member of members) {
        const digest = buildDigest(member, { allDays, todayKey, tomorrowKey, graceByMember, newlyFinedByMember })
        if (!digest) continue
        await sendReminder(idToken, member, digest.title, digest.body)
        notified++
      }
    } catch (e) {
      errors.push({ groupId, message: e.message })
    }
  }

  res.status(200).json({ ok: true, notified, missedDetected, groupsChecked: groupsSnap.size, errors })
}

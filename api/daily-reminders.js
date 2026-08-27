/**
 * Función serverless (Vercel) — recordatorios diarios de limpieza, disparados
 * por un cron EXTERNO (cron-job.org, una vez al día — ver CLAUDE.md). No usa
 * Vercel Cron a propósito: 1 sola ejecución/día en el plan gratis, y es por
 * cuenta, no por proyecto — se reserva para otro proyecto del usuario.
 *
 * Recorre TODOS los grupos y para cada uno calcula:
 *   - quién tiene un slot de limpieza pendiente HOY    → "🧹 Hoy te toca limpiar"
 *   - quién tiene un slot de limpieza pendiente MAÑANA → "📅 Mañana te toca limpiar"
 * y lo manda por Web Push + Telegram — así llega aunque NADIE haya abierto la
 * app en todo el día. A diferencia de esto, el resto de avisos de la app son
 * "reactivos": solo se disparan cuando alguien tiene la app abierta en ese
 * momento (no hay más cron que este en todo el proyecto).
 *
 * Requiere una sesión "de servicio": una cuenta de Firebase Auth dedicada, de
 * SOLO LECTURA (ver firestore.rules → isServiceAccount()), en vez de una
 * Firebase Admin service account con acceso total — mismo principio de
 * mínimo privilegio que el resto de /api (Web Push, Telegram).
 *
 * Variables de entorno requeridas:
 *   CRON_SECRET                          — cron-job.org lo manda como query
 *                                           param (?secret=...), evita que
 *                                           cualquiera en internet dispare envíos
 *   CRON_SERVICE_EMAIL / CRON_SERVICE_PASSWORD — login de la cuenta de servicio
 *   VITE_FIREBASE_*                      — las mismas que ya usa el cliente
 *   (el envío real reutiliza /api/send-push y /api/send-telegram, que ya
 *   tienen sus propias variables VAPID / TELEGRAM_BOT_TOKEN)
 */

import { initializeApp, getApps } from 'firebase/app'
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { getFirestore, collection, getDocs, query, where, doc, getDoc } from 'firebase/firestore'
import { addDays, format } from 'date-fns'
import {
  defaultCleaningSettings, slotsForDate, resolveAssignee, taskKeyOf,
} from '../src/utils/calculateCleaningRotation.js'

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

/** Tareas ya guardadas para una fecha concreta de un grupo, indexadas por taskKey. */
async function tasksByKeyForDate(db, groupId, dateKey) {
  const snap = await getDocs(query(collection(db, 'groups', groupId, 'cleaningTasks'), where('date', '==', dateKey)))
  const map = {}
  snap.forEach(d => { map[taskKeyOf(dateKey, d.data().slotId)] = d.data() })
  return map
}

/** Manda los avisos de un día concreto (hoy o mañana) para un grupo ya cargado. */
async function remindForDate(idToken, db, groupId, dateKey, settings, members, title, bodyFor) {
  const slots = slotsForDate(dateKey, settings)
  if (!slots.length) return 0

  const tasks = await tasksByKeyForDate(db, groupId, dateKey)
  let sent = 0

  for (const slot of slots) {
    const taskKey = taskKeyOf(dateKey, slot.slotId)
    const task    = tasks[taskKey] || null
    if ((task?.status || 'pending') !== 'pending') continue // ya hecho/fallado/justificado, no avisar

    const assignedTo = resolveAssignee(task, dateKey, slot.slotId, members, settings)
    if (!assignedTo) continue // sin asignar (modo manual) — eso lo cubre notifyCleaningUnassigned aparte

    const member = members.find(m => m.id === assignedTo)
    if (!member) continue

    await sendReminder(idToken, member, title, bodyFor(slot.zoneLabel))
    sent++
  }

  return sent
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

  const now        = new Date()
  const todayKey    = format(now, 'yyyy-MM-dd')
  const tomorrowKey = format(addDays(now, 1), 'yyyy-MM-dd')

  let notified = 0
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

      notified += await remindForDate(
        idToken, db, groupId, todayKey, settings, members,
        '🧹 Hoy te toca limpiar',
        zoneLabel => `No olvides: ${zoneLabel}. Márcalo como hecho cuando termines.`
      )
      notified += await remindForDate(
        idToken, db, groupId, tomorrowKey, settings, members,
        '📅 Mañana te toca limpiar',
        zoneLabel => `Recuerda: ${zoneLabel}, mañana. Aviso con tiempo para que no se te pase.`
      )
    } catch (e) {
      errors.push({ groupId, message: e.message })
    }
  }

  res.status(200).json({ ok: true, notified, groupsChecked: groupsSnap.size, errors })
}

/**
 * Función serverless (Vercel) — único componente "con servidor" de la app.
 * Envía Web Push real (llega aunque el navegador esté cerrado) firmando
 * cada envío con la clave privada VAPID, que nunca debe salir de aquí.
 *
 * Requiere un ID token de Firebase Auth válido en el header Authorization
 * (Bearer <token>) — sin esto, cualquiera en internet podría usar este
 * endpoint para mandar notificaciones arbitrarias a cualquier suscripción
 * que consiguiera. Se verifica el JWT contra las claves públicas de Firebase
 * (sin necesidad de una service account: no hace falta ningún secreto nuevo).
 *
 * Variables de entorno requeridas (Vercel → Settings → Environment Variables):
 *   VITE_VAPID_PUBLIC_KEY   (la misma que usa el cliente para suscribirse)
 *   VAPID_PRIVATE_KEY       (secreta, solo aquí)
 *   VITE_FIREBASE_PROJECT_ID (ya existe, se reutiliza para verificar el token)
 *   VAPID_SUBJECT           (opcional, "mailto:tu-correo@dominio.com")
 *
 * Body esperado: { subscriptions: [{endpoint, keys:{p256dh, auth}}], title, body, data? }
 */

import webpush from 'web-push'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
const jwks = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL))

/** Verifica un ID token de Firebase Auth. Devuelve el uid o null si no es válido. */
async function verifyFirebaseToken(authHeader) {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID
  if (!authHeader?.startsWith('Bearer ') || !projectId) return null
  const token = authHeader.slice('Bearer '.length)
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    })
    return typeof payload.sub === 'string' ? payload.sub : null
  } catch {
    return null
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const uid = await verifyFirebaseToken(req.headers.authorization)
  if (!uid) {
    res.status(401).json({ error: 'No autenticado' })
    return
  }

  const publicKey  = process.env.VITE_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) {
    res.status(500).json({ error: 'VAPID keys no configuradas en el servidor' })
    return
  }

  const { subscriptions, title, body, data } = req.body || {}
  if (!Array.isArray(subscriptions) || !subscriptions.length || !title) {
    res.status(400).json({ error: 'Faltan subscriptions o title' })
    return
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:soporte@cuentas-compartidas.app',
    publicKey,
    privateKey
  )

  const payload = JSON.stringify({ title, body: body || '', data: data || {} })

  const results = await Promise.allSettled(
    subscriptions.map(sub => webpush.sendNotification(sub, payload))
  )

  // Antes solo se contaba sent/failed sin guardar el motivo — un fallo real
  // (VAPID mal puesta, suscripción caducada — statusCode 404/410 típico de
  // Chrome/FCM cuando el navegador ya no la reconoce, etc.) quedaba invisible
  // tanto en los logs de Vercel como en la respuesta al cliente.
  const details = results.map(r => r.status === 'fulfilled'
    ? { ok: true }
    : { ok: false, statusCode: r.reason?.statusCode ?? null, message: r.reason?.body || r.reason?.message || 'Error desconocido' }
  )

  const sent   = details.filter(d => d.ok).length
  const failed = details.length - sent

  if (failed) console.error('[send-push] fallos:', JSON.stringify(details.filter(d => !d.ok)))

  res.status(200).json({ sent, failed, details })
}

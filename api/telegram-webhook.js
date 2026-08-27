/**
 * Función serverless (Vercel) — recibe las actualizaciones de Telegram
 * (configurado como webhook del bot, ver setWebhook en la documentación).
 *
 * Único propósito: cuando alguien manda "/start <código>" al bot, vincula
 * ese chat de Telegram con el código de un solo uso que la app generó
 * (utils/telegramLink.js) escribiendo `chatId` en /linkCodes/{code}.
 *
 * Deliberadamente NO usa una Firebase Admin service account (ningún secreto
 * nuevo con acceso total a Firestore) — usa el SDK cliente normal de Firebase,
 * apoyándose en una regla de Firestore muy estrecha (`linkCodes/{code}`:
 * solo puede pasar chatId de null a un número, una vez, nada más) para poder
 * escribir sin sesión de usuario. El propio cliente (que sí tiene sesión)
 * es quien, al ver el chatId aparecer, copia el vínculo a su perfil real.
 *
 * Variables de entorno requeridas:
 *   TELEGRAM_BOT_TOKEN            (del @BotFather)
 *   TELEGRAM_WEBHOOK_SECRET       (cadena aleatoria propia — se pasa como
 *                                  secret_token al configurar el webhook, y
 *                                  Telegram la reenvía en cada llamada para
 *                                  que podamos comprobar que es él quien
 *                                  llama y no cualquiera en internet)
 *   VITE_FIREBASE_*               (las mismas que ya usa el cliente)
 */

import { initializeApp, getApps } from 'firebase/app'
import { getFirestore, doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore'

const firebaseConfig = {
  apiKey:            process.env.VITE_FIREBASE_API_KEY,
  authDomain:        process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             process.env.VITE_FIREBASE_APP_ID,
}

function firestoreDb() {
  const app = getApps()[0] || initializeApp(firebaseConfig)
  return getFirestore(app)
}

async function replyTelegram(botToken, chatId, text) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ chat_id: chatId, text }),
  }).catch(() => {})
}

export default async function handler(req, res) {
  // Telegram solo espera un 200 rápido; cualquier otra cosa hace que reintente.
  if (req.method !== 'POST') {
    res.status(200).json({ ok: true })
    return
  }

  const botToken       = process.env.TELEGRAM_BOT_TOKEN
  const webhookSecret  = process.env.TELEGRAM_WEBHOOK_SECRET
  const receivedSecret = req.headers['x-telegram-bot-api-secret-token']
  if (!botToken || !webhookSecret || receivedSecret !== webhookSecret) {
    // Diagnóstico sin exponer los valores: solo si existen o no, para poder
    // distinguir "faltan variables de entorno" de "no coincide el secreto"
    // mirando los logs de la función en Vercel.
    console.warn('[telegram-webhook] auth fallida', {
      hasBotToken:      !!botToken,
      hasWebhookSecret: !!webhookSecret,
      receivedHeader:   !!receivedSecret,
      secretsMatch:     !!webhookSecret && webhookSecret === receivedSecret,
    })
    res.status(401).json({ error: 'Firma inválida' })
    return
  }

  const message = req.body?.message
  const chatId  = message?.chat?.id
  const text    = message?.text || ''

  if (chatId && text.startsWith('/start')) {
    const code = text.slice('/start'.length).trim()

    if (!code) {
      await replyTelegram(botToken, chatId,
        'Abre este bot desde el botón "Vincular Telegram" en Ajustes de Cuentas Compartidas, no directamente.')
      res.status(200).json({ ok: true })
      return
    }

    try {
      const ref  = doc(firestoreDb(), 'linkCodes', code)
      const snap = await getDoc(ref)
      if (!snap.exists() || snap.data().chatId != null) {
        await replyTelegram(botToken, chatId,
          'Ese enlace ya no es válido o caducó. Vuelve a Ajustes en la app y pulsa "Vincular Telegram" otra vez.')
      } else {
        await updateDoc(ref, { chatId, linkedAt: serverTimestamp() })
        await replyTelegram(botToken, chatId,
          '✅ ¡Vinculado! Ya puedes volver a la app — a partir de ahora también recibirás aquí los avisos.')
      }
    } catch (e) {
      console.error('[telegram-webhook]', e.message)
      await replyTelegram(botToken, chatId, 'Algo falló al vincular. Inténtalo de nuevo desde Ajustes en la app.')
    }
  }

  res.status(200).json({ ok: true })
}

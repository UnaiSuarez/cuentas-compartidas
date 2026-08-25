/**
 * Función serverless (Vercel) — envía avisos por Telegram, canal alternativo
 * a Web Push. Un bot de Telegram no depende de que el navegador siga vivo en
 * segundo plano (a diferencia de Web Push): llega como notificación nativa
 * de la propia app de Telegram, sin las restricciones de batería/background
 * execution del navegador.
 *
 * Requiere el mismo ID token de Firebase Auth que /api/send-push — mismo
 * motivo: sin esto, cualquiera podría usar este endpoint para mandar
 * mensajes arbitrarios a través de tu bot.
 *
 * Variables de entorno requeridas:
 *   TELEGRAM_BOT_TOKEN   (secreta, del @BotFather — solo aquí)
 *
 * Body esperado: { chatIds: [123456789, ...], title, body }
 */

import { verifyFirebaseToken } from './_shared.js'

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

  const botToken = process.env.TELEGRAM_BOT_TOKEN
  if (!botToken) {
    res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN no configurado en el servidor' })
    return
  }

  const { chatIds, title, body } = req.body || {}
  if (!Array.isArray(chatIds) || !chatIds.length) {
    res.status(400).json({ error: 'Faltan chatIds' })
    return
  }

  // Texto plano, sin parse_mode: un nombre con guion bajo o asterisco
  // rompería el parseo de Markdown de Telegram si lo activáramos.
  const text = [title, body].filter(Boolean).join('\n')

  const results = await Promise.allSettled(
    chatIds.map(chatId =>
      fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ chat_id: chatId, text }),
      }).then(async r => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok || !data.ok) throw new Error(data.description || `HTTP ${r.status}`)
        return data
      })
    )
  )

  const details = results.map(r => r.status === 'fulfilled'
    ? { ok: true }
    : { ok: false, message: r.reason?.message || 'Error desconocido' }
  )

  const sent   = details.filter(d => d.ok).length
  const failed = details.length - sent

  if (failed) console.error('[send-telegram] fallos:', JSON.stringify(details.filter(d => !d.ok)))

  res.status(200).json({ sent, failed, details })
}

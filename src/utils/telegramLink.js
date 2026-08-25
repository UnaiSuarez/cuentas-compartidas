/**
 * Vínculo cuenta ↔ chat de Telegram (canal alternativo a Web Push, sin las
 * restricciones de segundo plano del navegador). Flujo:
 *   1. El cliente crea un código de un solo uso en /linkCodes/{code}.
 *   2. Abre https://t.me/<bot>?start=<code> — el usuario pulsa "Iniciar".
 *   3. api/telegram-webhook.js recibe el /start y rellena chatId en ese doc.
 *   4. Este cliente, escuchando ese mismo doc, ve el chatId y lo copia a su
 *      perfil real (users/{uid}.telegramChatId) con una escritura normal.
 */

import { doc, setDoc, deleteDoc, onSnapshot, serverTimestamp } from 'firebase/firestore'
import { db } from '../config/firebase'

function randomCode() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)))
    .map(n => n.toString(36).padStart(7, '0'))
    .join('')
}

export async function createLinkCode(uid) {
  const code = randomCode()
  await setDoc(doc(db, 'linkCodes', code), { uid, chatId: null, createdAt: serverTimestamp() })
  return code
}

/** Llama a onLinked(chatId) en cuanto el webhook rellena el código. */
export function watchLinkCode(code, onLinked) {
  return onSnapshot(doc(db, 'linkCodes', code), snap => {
    const data = snap.data()
    if (data?.chatId != null) onLinked(data.chatId)
  })
}

export async function deleteLinkCode(code) {
  await deleteDoc(doc(db, 'linkCodes', code)).catch(() => {})
}

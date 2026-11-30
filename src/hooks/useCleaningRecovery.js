import { useState } from 'react'
import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { db } from '../config/firebase'
import { useApp } from '../context/AppContext'
import { useChat } from './useChat'
import { submitCleaningRecovery, reviewCleaningRecovery, approveCleaningRecoveryAsAdmin } from '../utils/cleaningRecoveryActions'

export function useCleaningRecovery() {
  const { groupId, userProfile } = useApp()
  const { sendSystemMessage } = useChat()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  async function record(type, turnKey, text) {
    try {
      await addDoc(collection(db, 'groups', groupId, 'cleaningActivity'), {
        type, taskKey: turnKey, date: turnKey.slice(0, 10), zoneLabel: 'Recuperación del turno',
        actorId: userProfile.id, actorName: userProfile.name, createdAt: serverTimestamp(),
      })
      await sendSystemMessage(text)
    } catch (cause) {
      console.warn('[cleaningRecovery] La solicitud/voto se guardó; falló el aviso:', cause.message)
    }
  }

  async function submit(turnKey, confirmedKeys) {
    if (!groupId || !userProfile) return false
    setSubmitting(true); setError(null)
    try {
      const basis = await submitCleaningRecovery(db, groupId, userProfile.id, turnKey, confirmedKeys)
      await record(basis.requiresReview === false ? 'recovery_approved' : 'recovery_submitted', turnKey,
        basis.requiresReview === false ? `${userProfile.name} declara los mínimos del ${basis.date} completados. Se aplica el ${basis.discountPercent} % de reducción sin revisión, según las condiciones de la multa; la racha se conserva.`
          : `${userProfile.name} solicita recuperar parte de la multa del ${basis.date}. Los demás miembros deben comprobar los mínimos y aprobarla.`)
      return true
    } catch (cause) {
      setError(cause.message)
      return false
    } finally { setSubmitting(false) }
  }

  async function review(recovery, approved, reason) {
    if (!groupId || !userProfile) return
    setSubmitting(true); setError(null)
    try {
      const status = await reviewCleaningRecovery(db, groupId, recovery.id, userProfile.id, userProfile.name, approved, reason)
      await record(status === 'approved' ? 'recovery_approved' : status === 'rejected' ? 'recovery_rejected' : 'recovery_vote',
        recovery.turnKey, status === 'approved' ? `Recuperación del ${recovery.date} aprobada por todos: se aplica un ${recovery.discountPercent} % de reducción sin borrar la multa original ni reiniciar la racha.`
          : status === 'rejected' ? `${userProfile.name} rebate la recuperación del ${recovery.date}: ${reason.trim()}. Se mantiene la multa completa.`
            : `${userProfile.name} confirma los mínimos de recuperación del ${recovery.date}. Faltan las demás aprobaciones.`)
    } catch (cause) { setError(cause.message) }
    finally { setSubmitting(false) }
  }

  async function approveAsAdmin(recovery, reason) {
    if (!groupId || !userProfile) return false
    setSubmitting(true); setError(null)
    try {
      await approveCleaningRecoveryAsAdmin(db, groupId, recovery.id, userProfile, reason)
      await record('recovery_admin_approved', recovery.turnKey,
        `${userProfile.name} valida como administrador la recuperación del ${recovery.date} sin esperar más votos: ${reason.trim()}. Se aplica el ${recovery.discountPercent} % previsto y se conserva la racha.`)
      return true
    } catch (cause) { setError(cause.message); return false }
    finally { setSubmitting(false) }
  }

  return { submit, review, approveAsAdmin, submitting, error }
}

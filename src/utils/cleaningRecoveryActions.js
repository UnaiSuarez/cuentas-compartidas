import { collection, getDocs, doc, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore'
import { activeUniqueFines } from './cleaningFines.js'
import { recoveryBasis, validateRecoverySubmission, voteRecovery } from './cleaningRecovery.js'
import { buildCalendarDays, defaultCleaningSettings, taskKeyOf } from './calculateCleaningRotation.js'

export async function submitCleaningRecovery(db, groupId, memberId, turnKey, confirmedKeys, now = Date.now()) {
  const [finesSnap, tasksSnap] = await Promise.all([
    getDocs(collection(db, 'groups', groupId, 'fines')),
    getDocs(collection(db, 'groups', groupId, 'cleaningTasks')),
  ])
  const candidateFines = activeUniqueFines(finesSnap.docs.map(snap => ({ id: snap.id, ...snap.data() })))
    .filter(fine => fine.memberId === memberId && fine.turnKey === turnKey)
  if (!candidateFines.length) throw new Error('No hay multas activas recuperables en este turno.')
  const ref = doc(db, 'groups', groupId, 'cleaningRecoveries', turnKey)
  const turnTasks = tasksSnap.docs.filter(snap => snap.data().date === turnKey.slice(0, 10))
  return runTransaction(db, async tx => {
    // Releer multas y tareas dentro de la transacción impide solicitar un
    // descuento sobre una multa que se acaba de corregir o reasignar.
    const [groupSnap, recoverySnap, ...snapshots] = await Promise.all([
      tx.get(doc(db, 'groups', groupId)), tx.get(ref),
      ...candidateFines.map(fine => tx.get(doc(db, 'groups', groupId, 'fines', fine.id))),
      ...turnTasks.map(snap => tx.get(snap.ref)),
    ])
    const group = groupSnap.data()
    if (!group?.memberIds.includes(memberId)) throw new Error('Ya no perteneces a esta sala.')
    if (recoverySnap.exists()) throw new Error('Ya se ha solicitado una recuperación para este turno.')
    const fines = snapshots.slice(0, candidateFines.length).filter(snap => snap.exists()).map(snap => ({ id: snap.id, ...snap.data() }))
    if (fines.length !== candidateFines.length || fines.some(fine => fine.status === 'reversed' || fine.memberId !== memberId)) {
      throw new Error('Las multas han cambiado. Actualiza el calendario.')
    }
    const tasksByKey = Object.fromEntries(snapshots.slice(candidateFines.length).filter(snap => snap.exists()).map(snap => {
      const task = snap.data()
      return [taskKeyOf(task.date, task.slotId), task]
    }))
    const basis = recoveryBasis(fines)
    const voters = validateRecoverySubmission(basis, memberId, group.memberIds, confirmedKeys, now)
    const settings = { ...defaultCleaningSettings(), ...(group.cleaningSettings || {}) }
    const [day] = buildCalendarDays(settings, group.memberIds.map(id => ({ id })), tasksByKey, new Date(`${basis.date}T00:00:00`), 0, 0)
    if (day.slots.some(slot => slot.assignedTo === memberId && (['pending', 'justification_pending'].includes(slot.status) || slot.task?.finePending))) {
      throw new Error('Espera a que terminen de resolverse las tareas y multas del turno antes de solicitar la recuperación.')
    }
    const { deadlineMillis, ...stored } = basis
    tx.set(ref, {
      ...stored, deadlineAt: Timestamp.fromMillis(deadlineMillis), submittedAt: serverTimestamp(),
      requiredVoterIds: voters, approvals: {}, rejections: {}, status: basis.requiresReview === false ? 'approved' : 'pending',
      ...(basis.requiresReview === false ? { resolvedAt: serverTimestamp() } : {}),
    })
    return basis
  })
}

export async function reviewCleaningRecovery(db, groupId, recoveryId, voterId, voterName, approved, reason = '') {
  return runTransaction(db, async tx => {
    const ref = doc(db, 'groups', groupId, 'cleaningRecoveries', recoveryId)
    const [snap, groupSnap] = await Promise.all([tx.get(ref), tx.get(doc(db, 'groups', groupId))])
    if (!groupSnap.data()?.memberIds.includes(voterId)) throw new Error('Ya no perteneces a esta sala.')
    if (!snap.exists()) throw new Error('No se ha encontrado la solicitud de recuperación.')
    const patch = voteRecovery(snap.data(), voterId, voterName, approved, reason)
    tx.update(ref, { ...patch, updatedAt: serverTimestamp(), ...(patch.status !== 'pending' ? { resolvedAt: serverTimestamp() } : {}) })
    return patch.status
  })
}

export async function approveCleaningRecoveryAsAdmin(db, groupId, recoveryId, actor, reason) {
  if (!reason?.trim() || reason.trim().length > 500) throw new Error('Indica un motivo de entre 1 y 500 caracteres para la validación del administrador.')
  return runTransaction(db, async tx => {
    const ref = doc(db, 'groups', groupId, 'cleaningRecoveries', recoveryId)
    const [snap, groupSnap] = await Promise.all([tx.get(ref), tx.get(doc(db, 'groups', groupId))])
    const group = groupSnap.data()
    if (group?.createdBy !== actor.id || !group.memberIds.includes(actor.id)) throw new Error('Solo el administrador de la sala puede validar sin esperar los votos.')
    if (!snap.exists()) throw new Error('No se ha encontrado la solicitud de recuperación.')
    if (snap.data().status !== 'pending') throw new Error('Esta recuperación ya está resuelta. Actualiza el historial.')
    tx.update(ref, { status: 'approved', updatedAt: serverTimestamp(), resolvedAt: serverTimestamp(),
      adminResolution: { by: actor.id, byName: actor.name, reason: reason.trim(), at: serverTimestamp() } })
  })
}

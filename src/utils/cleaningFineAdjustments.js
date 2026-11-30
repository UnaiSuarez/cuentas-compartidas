import { collection, doc, getDocs, runTransaction, serverTimestamp } from 'firebase/firestore'
import { fineNetAmount } from './cleaningFines.js'
import { attachApprovedRecoveries } from './cleaningRecovery.js'

export function fineAdjustment(fine, amount, reason, actor, now) {
  const cents = Math.round(Number(amount) * 100)
  const previous = Math.round(fineNetAmount(fine) * 100)
  if (amount === '' || !Number.isFinite(Number(amount)) || !Number.isSafeInteger(cents)
    || Math.abs(Number(amount) * 100 - cents) > 0.000001
    || cents < 0 || cents >= previous) throw new Error('El nuevo importe debe ser menor que el actual, con un máximo de dos decimales, y no puede ser negativo.')
  if (!reason.trim() || reason.trim().length > 500) throw new Error('Indica un motivo de entre 1 y 500 caracteres.')
  return { amountCents: cents, previousAmountCents: previous, reason: reason.trim(),
    by: actor.id, byName: actor.name, at: now, kind: cents === 0 ? 'waived' : 'reduced' }
}

// La multa original se conserva. El ajuste fija un máximo, sin sumar dos
// veces descuentos de recuperación y correcciones del administrador.
export async function adjustCleaningFine(db, groupId, fineId, actor, amount, reason) {
  const finesRef = collection(db, 'groups', groupId, 'fines')
  const [finesSnap, recoveriesSnap] = await Promise.all([
    getDocs(finesRef), getDocs(collection(db, 'groups', groupId, 'cleaningRecoveries')),
  ])
  const target = finesSnap.docs.find(snap => snap.id === fineId)?.data()
  if (!target) throw new Error('No se ha encontrado la multa.')
  const waived = Number(amount) === 0 && amount !== ''
  const affected = finesSnap.docs.filter(snap => snap.id === fineId
    || (waived && target.taskKey && snap.data().taskKey === target.taskKey && snap.data().status !== 'reversed'))
  return runTransaction(db, async tx => {
    const [groupSnap, ...snaps] = await Promise.all([
      tx.get(doc(db, 'groups', groupId)), ...finesSnap.docs.map(snap => tx.get(snap.ref)),
      ...recoveriesSnap.docs.map(snap => tx.get(snap.ref)),
    ])
    const group = groupSnap.data()
    if (group?.createdBy !== actor.id || !group.memberIds.includes(actor.id)) throw new Error('Solo el administrador de la sala puede ajustar multas.')
    const recoveries = snaps.slice(finesSnap.docs.length).filter(snap => snap.exists()).map(snap => ({ id: snap.id, ...snap.data() }))
    const fineSnaps = snaps.slice(0, finesSnap.docs.length)
    const fines = attachApprovedRecoveries(fineSnaps.filter(snap => snap.exists()).map(snap => ({ id: snap.id, ...snap.data() })), recoveries)
    const fine = fines.find(item => item.id === fineId)
    if (!fine || fine.status === 'reversed') throw new Error('Esta multa ya está anulada. Actualiza el historial.')
    const adjustment = fineAdjustment(fine, amount, reason, actor, new Date())
    for (const snap of fineSnaps) {
      if (!affected.some(item => item.id === snap.id) || !snap.exists() || snap.data().status === 'reversed') continue
      const current = fines.find(item => item.id === snap.id)
      const entry = snap.id === fineId ? adjustment : { ...adjustment, previousAmountCents: Math.round(fineNetAmount(current) * 100) }
      tx.update(snap.ref, { adminAdjustment: entry,
        adjustmentHistory: [...(current.adjustmentHistory || []), entry],
        ...(waived ? { status: 'reversed', reversedAt: serverTimestamp(), reversedBy: actor.id, reversedByName: actor.name } : {}),
      })
    }
    return adjustment
  })
}

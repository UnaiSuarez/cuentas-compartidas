import { deleteField, serverTimestamp } from 'firebase/firestore'
import { fineNetAmount } from './cleaningFines.js'
import { rewardTransaction } from './cleaningRewardActions.js'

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
  const waived = Number(amount) === 0 && amount !== ''
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, fines }) => {
    if (!admin) throw new Error('Solo el administrador de la sala puede ajustar multas.')
    const fine = fines.find(item => item.id === fineId)
    if (!fine || fine.status === 'reversed') throw new Error('Esta multa ya está anulada. Actualiza el historial.')
    fineAdjustment(fine, amount, reason, actor, new Date()) // validates requested NET amount
    const capAmount = waived ? 0 : (Math.round(Number(amount) * 100) + (fine.rewardDiscountCents || 0)) / 100
    const adjustment = fineAdjustment({ ...fine, rewardDiscountCents: 0 }, capAmount, reason, actor, new Date())
    for (const current of fines) {
      if (current.status === 'reversed' || (current.id !== fineId && !(waived && fine.taskKey && current.taskKey === fine.taskKey))) continue
      const entry = current.id === fineId ? adjustment : { ...adjustment, previousAmountCents: Math.round(fineNetAmount({ ...current, rewardDiscountCents: 0 }) * 100) }
      tx.update(ref('fines', current.id), { adminAdjustment: entry,
        adjustmentHistory: [...(current.adjustmentHistory || []), entry],
        ...(Number.isSafeInteger(current.reviewedAmountCents) ? { reviewedAmountCents: deleteField() } : {}),
        ...(waived ? { status: 'reversed', reversedAt: serverTimestamp(), reversedBy: actor.id, reversedByName: actor.name } : {}),
      })
    }
    return adjustment
  })
}

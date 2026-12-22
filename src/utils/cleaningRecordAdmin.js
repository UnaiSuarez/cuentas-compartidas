import { collection, deleteField, getDocs, query, where } from 'firebase/firestore'
import { activeUniqueFines, fineNetAmount } from './cleaningFines.js'
import { allocateReward, attachCleaningRewards, rewardIsValid } from './cleaningRewards.js'
import { rewardTransaction } from './cleaningRewardActions.js'

function amountInCents(amount) {
  const cents = Math.round(Number(amount) * 100)
  if (!String(amount ?? '').trim() || !Number.isSafeInteger(cents) || cents < 0
    || Math.abs(Number(amount) * 100 - cents) > 0.000001) {
    throw new Error('Introduce un importe válido con un máximo de dos decimales.')
  }
  return cents
}

function requireAdmin(admin) {
  if (!admin) throw new Error('Solo el administrador de la sala puede realizar esta acción.')
}

export function editFineAmount(db, groupId, actor, id, amount) {
  const cents = amountInCents(amount)
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, fines }) => {
    requireAdmin(admin)
    const fine = activeUniqueFines(fines).find(item => item.id === id)
    if (!fine) throw new Error('Solo puedes editar el importe de una multa vigente.')
    if (Math.round(fineNetAmount(fine) * 100) === cents) return
    const reviewedAmountCents = cents + (fine.rewardDiscountCents || 0)
    if (!Number.isSafeInteger(reviewedAmountCents)) throw new Error('El importe es demasiado alto.')
    tx.update(ref('fines', id), { reviewedAmountCents })
  })
}

export function editRewardAmount(db, groupId, actor, id, amount) {
  const amountCents = amountInCents(amount)
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, fines, rewards, tasks }) => {
    requireAdmin(admin)
    const reward = rewards.find(item => item.id === id)
    if (!reward) throw new Error('No se encuentra la compensación.')
    if (amountCents === reward.amountCents) return
    const available = attachCleaningRewards(fines, rewards.filter(item => item.id !== id), tasks)
    const allocation = rewardIsValid(reward, tasks, fines)
      ? allocateReward(available, reward.memberId, amountCents)
      : { allocations: {}, appliedCents: 0 }
    tx.update(ref('cleaningRewards', id), { amountCents, ...allocation })
  })
}

function activityByKey(db, groupId, key) {
  return getDocs(query(collection(db, 'groups', groupId, 'cleaningActivity'), where('taskKey', '==', key)))
}

export function deleteRewardPermanently(db, groupId, actor, id) {
  return rewardTransaction(db, groupId, actor, async ({ tx, ref, admin, rewards }) => {
    requireAdmin(admin)
    const reward = rewards.find(item => item.id === id)
    if (!reward) return
    const [reviews, events] = await Promise.all([
      getDocs(query(collection(db, 'groups', groupId, 'cleaningRewardReviews'), where('rewardId', '==', id))),
      activityByKey(db, groupId, id),
    ])
    for (const review of reviews.docs) tx.delete(review.ref)
    for (const event of events.docs) {
      if (event.data().type?.startsWith('reward_')) tx.delete(event.ref)
    }
    // Reserve only the generated ID, so a deleted automatic award cannot be issued again.
    if (reward.kind === 'streak') tx.set(ref('cleaningRewardSuppressions', id), {})
    tx.delete(ref('cleaningRewards', id))
  })
}

function omitIds(map, ids) {
  return Object.fromEntries(Object.entries(map || {}).filter(([id]) => !ids.has(id)))
}

export function deleteFinePermanently(db, groupId, actor, id) {
  return rewardTransaction(db, groupId, actor, async ({ tx, ref, admin, fines, rewards, tasks, recoveries }) => {
    requireAdmin(admin)
    const fine = fines.find(item => item.id === id)
    if (!fine) return
    const canonical = activeUniqueFines(fines).some(item => item.id === id)
    // Removing the current charge also removes older copies of that same charge.
    const removed = fines.filter(item => item.id === id
      || (canonical && fine.taskKey && item.taskKey === fine.taskKey && item.memberId === fine.memberId))
    const ids = new Set(removed.map(item => item.id))
    if (canonical && fine.taskKey && fines.some(item => item.taskKey === fine.taskKey
      && item.status !== 'reversed' && !ids.has(item.id))) {
      throw new Error('Hay otra multa activa de distinta persona para esta tarea. Revisa primero ese registro.')
    }
    // Track creation of the turn's recovery even when it did not appear in the initial query.
    const recoveryDoc = fine.turnKey ? await tx.get(ref('cleaningRecoveries', fine.turnKey)) : null
    const currentRecoveries = recoveryDoc?.exists()
      ? [...recoveries.filter(item => item.id !== recoveryDoc.id), { ...recoveryDoc.data(), id: recoveryDoc.id }]
      : recoveries
    const linked = currentRecoveries.filter(recovery => recovery.fineIds?.some(fineId => ids.has(fineId)))
    const emptied = linked.filter(recovery => recovery.fineIds.every(fineId => ids.has(fineId)))
    const events = await Promise.all(emptied.map(recovery => activityByKey(db, groupId, recovery.turnKey)))
    for (const snapshot of events) {
      for (const event of snapshot.docs) {
        if (event.data().type?.startsWith('recovery_')) tx.delete(event.ref)
      }
    }
    for (const recovery of linked) {
      const fineIds = recovery.fineIds.filter(fineId => !ids.has(fineId))
      if (!fineIds.length) {
        tx.delete(ref('cleaningRecoveries', recovery.id))
        continue
      }
      const originalAmounts = omitIds(recovery.originalAmounts, ids)
      const discounts = omitIds(recovery.discounts, ids)
      tx.update(ref('cleaningRecoveries', recovery.id), {
        fineIds, originalAmounts, discounts, retainedDiscounts: true,
        minimumChecks: recovery.minimumChecks.filter(check => !ids.has(check.fineId)),
        originalTotal: Object.values(originalAmounts).reduce((sum, value) => sum + value, 0) / 100,
        discountTotal: Object.values(discounts).reduce((sum, value) => sum + value, 0) / 100,
      })
    }
    for (const reward of rewards) {
      if (!Object.keys(reward.allocations || {}).some(fineId => ids.has(fineId))) continue
      const allocations = omitIds(reward.allocations, ids)
      tx.update(ref('cleaningRewards', reward.id), {
        allocations, appliedCents: Object.values(allocations).reduce((sum, value) => sum + value, 0),
      })
    }
    const task = tasks.find(item => item.id === fine.taskKey)
    if (task?.status === 'missed' && (canonical || ids.has(task.fineId))) {
      tx.update(ref('cleaningTasks', task.id), { finePending: false, ...(ids.has(task.fineId) ? { fineId: deleteField() } : {}) })
    }
    for (const item of removed) tx.delete(ref('fines', item.id))
  })
}

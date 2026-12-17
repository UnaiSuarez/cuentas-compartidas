import { collection, doc, getDocs, runTransaction, serverTimestamp } from 'firebase/firestore'
import { attachApprovedRecoveries } from './cleaningRecovery.js'
import { allocateReward, attachCleaningRewards, defaultRewardSettings, streakCandidates } from './cleaningRewards.js'

const validReason = reason => {
  if (!reason?.trim() || reason.trim().length > 500) throw new Error('Indica un motivo de entre 1 y 500 caracteres.')
  return reason.trim()
}

/** Lock precedes collection reads so concurrent approvals cannot reuse the same debt. */
export async function rewardTransaction(db, groupId, actor, action, service = false) {
  return runTransaction(db, async tx => {
    const ref = (...path) => doc(db, 'groups', groupId, ...path)
    const lockRef = ref('cleaningRewardControl', 'main')
    const [lock, group, settings] = await Promise.all([tx.get(lockRef), tx.get(ref()), tx.get(ref('cleaningRewardSettings', 'main'))])
    const groupData = group.data()
    if (service && !settings.data()?.streak?.enabled) return
    if (!service && !groupData?.memberIds?.includes(actor.id)) throw new Error('Debes pertenecer al grupo.')
    const admin = service || groupData.createdBy === actor.id
    const snapshots = await Promise.all(['fines', 'cleaningRecoveries', 'cleaningTasks', 'cleaningRewards'].map(name => getDocs(collection(db, 'groups', groupId, name))))
    // Track existing documents as well as the lock, including concurrent task corrections.
    const tracked = await Promise.all(snapshots.flatMap(snap => snap.docs.map(item => tx.get(item.ref))))
    let offset = 0
    const [rawFines, recoveries, tasks, rewards] = snapshots.map(snap => {
      const current = tracked.slice(offset, offset + snap.docs.length); offset += snap.docs.length
      return current.filter(item => item.exists()).map(item => ({ id: item.id, ...item.data() }))
    })
    const fines = attachCleaningRewards(attachApprovedRecoveries(rawFines, recoveries), rewards, tasks)
    const result = await action({ tx, ref, admin, settings: settings.data() || defaultRewardSettings(), fines, tasks, rewards, group: groupData })
    tx.set(lockRef, { revision: (lock.data()?.revision || 0) + 1 })
    return result
  })
}

export function saveRewardSettings(db, groupId, actor, settings) {
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, settings: previous }) => {
    if (!admin) throw new Error('Solo el administrador puede editar los ajustes.')
    if (!Array.isArray(settings.tasks) || settings.tasks.length > 30 || new Set(settings.tasks.map(task => task.id)).size !== settings.tasks.length) throw new Error('Revisa la lista de tareas.')
    for (const task of settings.tasks) if (!task.label.trim() || !task.description.trim() || task.description.length > 1500 || !Number.isSafeInteger(task.amountCents) || task.amountCents < 1) throw new Error('Cada tarea necesita nombre, descripción e importe positivo en céntimos.')
    if (!Number.isSafeInteger(settings.streak.weeks) || settings.streak.weeks < 1 || settings.streak.weeks > 52 || !Number.isSafeInteger(settings.streak.amountCents) || settings.streak.amountCents < 1) throw new Error('La racha requiere entre 1 y 52 semanas y un importe positivo.')
    const changed = JSON.stringify([settings.streak.enabled, settings.streak.weeks, settings.streak.amountCents]) !== JSON.stringify([previous.streak.enabled, previous.streak.weeks, previous.streak.amountCents])
    const today = new Date().toISOString().slice(0, 10)
    const monday = new Date(`${today}T12:00:00Z`); monday.setUTCDate(monday.getUTCDate() + ((8 - (monday.getUTCDay() || 7)) % 7 || 7))
    const streak = changed ? { ...settings.streak, startsOn: monday.toISOString().slice(0, 10), version: String(Date.now()) } : previous.streak
    tx.set(ref('cleaningRewardSettings', 'main'), { ...settings, streak, updatedAt: serverTimestamp() })
  })
}

export function submitExtraTask(db, groupId, actor, taskId, note) {
  validReason(note)
  return rewardTransaction(db, groupId, actor, ({ tx, ref, settings, rewards, fines }) => {
    const task = settings.tasks.find(item => item.id === taskId && item.enabled)
    if (!task) throw new Error('Esta tarea ya no está disponible.')
    if (rewards.some(item => item.memberId === actor.id && item.taskId === taskId && item.status === 'pending')) throw new Error('Ya tienes una realización pendiente de esta tarea.')
    if (!Object.keys(allocateReward(fines, actor.id, task.amountCents).allocations).length) throw new Error('No tienes multas pendientes que compensar.')
    const id = doc(collection(db, 'groups', groupId, 'cleaningRewards')).id
    const allocation = { allocations: {}, appliedCents: 0 }
    tx.set(ref('cleaningRewards', id), { kind: 'extra', taskId, label: task.label, description: task.description,
      amountCents: task.amountCents, memberId: actor.id, memberName: actor.name, note: note.trim(),
      taskSnapshot: task, requiresReview: true, status: 'pending', ...allocation,
      createdAt: serverTimestamp(), completedAt: serverTimestamp(), basis: [],
    })
    return id // no frequency or exclusivity lock
  })
}

export function reviewExtraTask(db, groupId, actor, id, accept, reason) {
  const explanation = validReason(reason)
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, rewards, fines }) => {
    if (!admin) throw new Error('Solo el administrador puede resolver.')
    const reward = rewards.find(item => item.id === id)
    if (reward?.kind !== 'extra' || reward.status !== 'pending') throw new Error('Esta realización ya no está pendiente.')
    const allocation = accept ? allocateReward(fines, reward.memberId, reward.amountCents) : { allocations: {}, appliedCents: 0 }
    tx.update(ref('cleaningRewards', id), { status: accept ? 'approved' : 'rejected', ...allocation,
      resolution: { by: actor.id, byName: actor.name, reason: explanation, at: serverTimestamp() } })
  })
}

export function disputeExtraTask(db, groupId, actor, id, reason) {
  const explanation = validReason(reason)
  return rewardTransaction(db, groupId, actor, ({ tx, ref, rewards }) => {
    if (rewards.find(item => item.id === id)?.status !== 'approved') throw new Error('Solo se puede revisar una realización aprobada.')
    const reviewRef = ref('cleaningRewardReviews', `${id}_${actor.id}`)
    return tx.get(reviewRef).then(snap => {
      if (snap.exists()) throw new Error('Ya has planteado una duda para esta realización.')
      tx.set(reviewRef, { rewardId: id, by: actor.id, byName: actor.name, reason: explanation, status: 'pending', at: serverTimestamp() })
    })
  })
}

export function resolveExtraDispute(db, groupId, actor, reviewId, accept, reason) {
  const explanation = validReason(reason)
  return rewardTransaction(db, groupId, actor, async ({ tx, ref, admin, rewards }) => {
    if (!admin) throw new Error('Solo el administrador puede resolver.')
    const reviewRef = ref('cleaningRewardReviews', reviewId), snap = await tx.get(reviewRef)
    const review = snap.data()
    if (review?.status !== 'pending') throw new Error('La duda ya está resuelta.')
    const resolution = { by: actor.id, byName: actor.name, reason: explanation, at: serverTimestamp() }
    if (accept && rewards.find(item => item.id === review.rewardId)?.status === 'approved') tx.update(ref('cleaningRewards', review.rewardId), { status: 'revoked', revocation: resolution })
    tx.update(reviewRef, { status: accept ? 'accepted' : 'rejected', resolution })
  })
}

export function syncStreakRewards(db, groupId, members, today, actor, service = false) {
  return rewardTransaction(db, groupId, actor, ({ tx, ref, admin, settings, group, tasks, rewards, fines }) => {
    if (!admin) throw new Error('Solo el administrador o el cron pueden registrar bonificaciones.')
    for (const candidate of streakCandidates(settings, group.cleaningSettings, members, tasks, today, fines)) {
      if (rewards.some(item => item.id === candidate.id)) continue
      const lastDay = new Date(`${candidate.week}T12:00:00Z`); lastDay.setUTCDate(lastDay.getUTCDate() + 6)
      const cutoff = lastDay.toISOString().slice(0, 10)
      const allocation = allocateReward(fines.filter(fine => !fine.date || fine.date <= cutoff), candidate.memberId, candidate.amountCents)
      const entry = { ...candidate, ...allocation, status: 'approved', createdAt: serverTimestamp() }
      tx.set(ref('cleaningRewards', candidate.id), entry)
      // Include new allocations in this pass, so multiple awards cannot spend the same fine.
      for (const fine of fines) fine.rewardDiscountCents = (fine.rewardDiscountCents || 0) + (allocation.allocations[fine.id] || 0)
    }
  }, service)
}

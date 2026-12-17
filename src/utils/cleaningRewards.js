import { activeUniqueFines, fineNetAmount } from './cleaningFines.js'
import { buildCalendarDays, taskKeyOf } from './calculateCleaningRotation.js'

export const DEFAULT_EXTRA_TASKS = [
  ['oven', 'Limpiar el horno', 500, 'Limpiar interior y puerta. Retirar grasa y restos de rejillas y bandejas.'],
  ['fridge', 'Limpiar la nevera', 500, 'Limpiar interior, baldas, cajones y juntas. Secar y volver a colocar el contenido.'],
  ['windows', 'Limpiar ventanas comunes', 500, 'Limpiar cristales por dentro, marcos y guías accesibles.'],
  ['hood', 'Desengrasar la campana', 750, 'Desengrasar superficies y limpiar filtros según las instrucciones del fabricante.'],
  ['cupboards', 'Limpiar armarios de cocina', 500, 'Vaciar y limpiar interiores y baldas. Secar y volver a colocar el contenido.'],
  ['dishwasher', 'Limpiar el lavavajillas', 500, 'Limpiar filtro, juntas, bordes y restos del interior. Ejecutar el mantenimiento indicado por el fabricante.'],
].map(([id, label, amountCents, description]) => ({ id, label, amountCents, description, enabled: true }))

export function defaultRewardSettings() {
  return { tasks: DEFAULT_EXTRA_TASKS, requiresReview: true, streak: { enabled: false, weeks: 3, amountCents: 500, startsOn: null, version: null } }
}
export const rewardTime = value => value?.toMillis?.() ?? value?.getTime?.() ?? (value?.seconds ? value.seconds * 1000 : 0)
export function rewardIsValid(reward, tasks, fines = []) {
  if (reward.status !== 'approved' || reward.adminCorrection?.hidden) return false
  if (reward.adminCorrection?.forceValid === true) return true
  if (reward.kind !== 'streak') return true
  const byKey = new Map(tasks.map(task => [taskKeyOf(task.date, task.slotId), task]))
  const weeks = new Set((reward.basis || []).map(item => weekOf(item.taskKey.slice(0, 10))))
  if (activeUniqueFines(fines).some(fine => fine.memberId === reward.memberId && fine.date && weeks.has(weekOf(fine.date)))) return false
  return tasks.filter(task => task.assignedTo === reward.memberId && weeks.has(weekOf(task.date))).every(task => task.status === 'done')
    && reward.basis?.length > 0 && reward.basis.every(item => {
    const task = byKey.get(item.taskKey)
    return task?.status === 'done' && task.assignedTo === reward.memberId && rewardTime(task.doneAt) === item.doneAt
  })
}

/** Allocations are frozen: unused credit never reaches a future fine. */
export function attachCleaningRewards(fines, rewards = [], tasks = []) {
  return fines.map(fine => {
    const entries = rewards.filter(reward => reward.allocations?.[fine.id] > 0).map(reward => ({
      id: reward.id, label: reward.label, amountCents: reward.allocations[fine.id],
      active: rewardIsValid(reward, tasks, fines), kind: reward.kind, resolution: reward.adminCorrection || reward.revocation || reward.resolution,
    }))
    return { ...fine, rewardEntries: entries, rewardDiscountCents: entries.filter(entry => entry.active).reduce((sum, entry) => sum + entry.amountCents, 0) }
  })
}

export function allocateReward(fines, memberId, amountCents) {
  let remaining = amountCents
  const allocations = {}
  activeUniqueFines(fines).filter(fine => fine.memberId === memberId)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.id.localeCompare(b.id))
    .forEach(fine => {
      const applied = Math.min(remaining, Math.round(fineNetAmount(fine) * 100))
      if (applied > 0) { allocations[fine.id] = applied; remaining -= applied }
    })
  return { allocations, appliedCents: amountCents - remaining }
}

const weekOf = date => {
  const day = new Date(`${date}T12:00:00Z`)
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7)
  return day.toISOString().slice(0, 10)
}

/** Only closed assigned weeks count; empty weeks are neutral. */
function evaluateStreaks(settings, cleaningSettings, members, tasks, today, fines = []) {
  const policy = settings.streak
  if (!policy?.enabled || !policy.startsOn || policy.startsOn > today) return { candidates: [], progress: members.map(member => ({ memberId: member.id, completed: 0 })) }
  const start = new Date(`${policy.startsOn}T00:00:00`)
  const end = new Date(`${today}T00:00:00`)
  const count = Math.ceil((end - start) / 86400000)
  const byKey = Object.fromEntries(tasks.map(task => [taskKeyOf(task.date, task.slotId), task]))
  const days = buildCalendarDays(cleaningSettings, members, byKey, end, count, 0)
  const results = [], progress = []
  for (const member of members) {
    const weeks = new Map()
    for (const day of days) {
      if (day.date < policy.startsOn || weekOf(day.date) >= weekOf(today)) continue
      for (const slot of day.slots.filter(slot => slot.assignedTo === member.id)) {
        const key = weekOf(day.date)
        weeks.set(key, [...(weeks.get(key) || []), slot])
      }
    }
    let completed = 0, basis = []
    for (const [week, slots] of [...weeks].sort(([a], [b]) => a.localeCompare(b))) {
      const fined = activeUniqueFines(fines).some(fine => fine.memberId === member.id && fine.date && weekOf(fine.date) === week)
      if (fined || !slots.every(slot => slot.status === 'done')) { completed = 0; basis = []; continue }
      completed++
      basis.push(...slots.map(slot => ({ taskKey: taskKeyOf(slot.date, slot.slotId), doneAt: rewardTime(slot.task?.doneAt) })))
      if (completed % policy.weeks === 0) results.push({
        id: `streak_${policy.version}_${member.id}_${week}_from_${basis[0].taskKey.slice(0, 10)}`, kind: 'streak', memberId: member.id, memberName: member.name,
        label: `Racha de ${policy.weeks} semanas completas`, amountCents: policy.amountCents, basis: [...basis], week,
      })
    }
    progress.push({ memberId: member.id, completed, remaining: policy.weeks - completed % policy.weeks })
  }
  return { candidates: results, progress }
}

export const streakCandidates = (...args) => evaluateStreaks(...args).candidates
export const streakProgress = (...args) => evaluateStreaks(...args).progress

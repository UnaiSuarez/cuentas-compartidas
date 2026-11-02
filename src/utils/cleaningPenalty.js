import { differenceInCalendarDays } from 'date-fns'
import { buildCalendarDays, taskKeyOf } from './calculateCleaningRotation.js'
import { checklistForZone } from './cleaningChecklists.js'
import { isRecoveryMinimum, recoverySettings } from './cleaningRecovery.js'

export function penaltyConfig(penalty = {}) {
  return {
    baseAmount: Number(penalty.fineAmount ?? 2),
    escalationMode: ['add', 'multiply'].includes(penalty.escalationMode) ? penalty.escalationMode : 'none',
    escalationValue: Number(penalty.escalationValue ?? (penalty.escalationMode === 'multiply' ? 2 : 1)),
  }
}

export function checkPenaltyConfig(penalty) {
  const { baseAmount, escalationMode, escalationValue } = penaltyConfig(penalty)
  if (!Number.isFinite(baseAmount) || baseAmount < 0) throw new Error('El importe por check debe ser un número igual o mayor que 0.')
  if (!Number.isFinite(escalationValue) || escalationValue < (escalationMode === 'multiply' ? 1 : 0)) {
    throw new Error(escalationMode === 'multiply' ? 'El multiplicador debe ser igual o mayor que 1.' : 'El incremento debe ser igual o mayor que 0.')
  }
}

export function checkUnitAmount(penalty, offenseNumber = 1) {
  checkPenaltyConfig(penalty)
  const { baseAmount, escalationMode, escalationValue } = penaltyConfig(penalty)
  const repeats = Math.max(0, offenseNumber - 1)
  const amount = escalationMode === 'add' ? baseAmount + escalationValue * repeats
    : escalationMode === 'multiply' ? baseAmount * escalationValue ** repeats : baseAmount
  const cents = Math.round((amount + Number.EPSILON) * 100)
  if (!Number.isSafeInteger(cents)) throw new Error('La progresión de multas supera el importe permitido. Revisa los ajustes.')
  return cents / 100
}

// Las definiciones se congelan al empezar a guardar el turno: renombrar o
// editar la lista después no debe cambiar qué checks quedaban pendientes.
export function checklistItemsForSlot(slot, settings) {
  const zone = settings.zones?.find(item => item.id === slot.slotId)
  const items = slot.task?.checklistItems ?? slot.checklist ?? checklistForZone(zone || { id: slot.slotId, label: slot.zoneLabel })
  return items.map(item => ({ id: item.id, label: item.label, recoveryRequired: isRecoveryMinimum(item), ...(item.tip ? { tip: item.tip } : {}) }))
}

// Un turno es persona+fecha, agrupando todas las zonas. El calendario
// incluye las otras zonas del turno y todo el historial, no solo la ventana
// de detección de 14 días. Los pendientes automáticos sin documento no
// suman incumplimientos históricos hasta que la detección los resuelva.
export function previousMissedTurns(memberId, date, settings, members, tasksByKey, today) {
  const dates = [settings.startDate, ...Object.values(tasksByKey).map(task => task.date)]
    .filter(value => value && value <= date)
  if (!dates.length) return 0
  const firstDate = dates.sort()[0]
  const daysBefore = differenceInCalendarDays(new Date(`${date}T00:00:00`), new Date(`${firstDate}T00:00:00`))
  const days = buildCalendarDays(settings, members, tasksByKey, new Date(`${date}T00:00:00`), daysBefore, 0)
  let streak = 0
  for (const day of days) {
    if (day.date >= date) continue
    const mine = day.slots.filter(slot => slot.assignedTo === memberId)
    if (!mine.length) continue
    const daysLate = differenceInCalendarDays(new Date(`${today}T00:00:00`), day.dateObj)
    const failed = mine.some(slot => slot.status === 'missed'
      || (slot.status === 'pending' && slot.task && daysLate > Number(settings.graceDays || 0))
      || (slot.status === 'justification_pending' && slot.task?.justification?.deadline < today))
    if (failed) streak++
    else if (mine.some(slot => slot.status === 'done') && mine.every(slot => ['done', 'excused'].includes(slot.status))) streak = 0
    // Un turno enteramente justificado no aumenta ni reinicia la racha.
  }
  return streak
}

export function cleaningFineSnapshot(slot, memberId, settings, members, tasksByKey, today, fines = []) {
  const task = tasksByKey[slot.taskKey] || slot.task || {}
  const resolved = { ...slot, task }
  const items = checklistItemsForSlot(resolved, settings)
  const pendingChecks = task.status === 'done' ? [] : items
    .filter(item => !task.checklist?.[item.id]?.checked)
    .map(({ id, label }) => ({ id, label }))
  if (!pendingChecks.length) return null
  const turnKey = `${slot.date}_${memberId}`
  const pricedTurn = fines.find(fine => fine.status !== 'reversed' && fine.policyVersion === 2 && fine.turnKey === turnKey)
  const offenseNumber = pricedTurn?.offenseNumber ?? previousMissedTurns(memberId, slot.date, settings, members, tasksByKey, today) + 1
  const unitAmount = pricedTurn?.unitAmount ?? checkUnitAmount(settings.penalty, offenseNumber)
  const amountCents = Math.round(unitAmount * 100) * pendingChecks.length
  if (!Number.isSafeInteger(amountCents)) throw new Error('El importe de la multa es demasiado alto. Revisa los ajustes.')
  return {
    amount: amountCents / 100,
    policyVersion: 2,
    pendingChecks,
    pendingCount: pendingChecks.length,
    totalChecks: items.length,
    unitAmount,
    ...(pricedTurn ? {
      baseAmount: pricedTurn.baseAmount, escalationMode: pricedTurn.escalationMode, escalationValue: pricedTurn.escalationValue,
    } : penaltyConfig(settings.penalty)),
    offenseNumber,
    turnKey,
    recoveryPolicy: {
      ...(pricedTurn ? { ...recoverySettings({ recovery: pricedTurn.recoveryPolicy }), enabled: pricedTurn.recoveryPolicy?.enabled === true }
        : recoverySettings(settings.penalty)),
      minimumChecks: items.filter(item => isRecoveryMinimum(item) && pendingChecks.some(pending => pending.id === item.id))
        .map(({ id, label }) => ({ id, label })),
    },
    taskKey: slot.taskKey || taskKeyOf(slot.date, slot.slotId),
  }
}

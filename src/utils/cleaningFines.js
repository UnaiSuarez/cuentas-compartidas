function newestFirst(a, b) {
  const timeOf = fine => fine.createdAt?.toMillis?.() ?? fine.createdAt?.getTime?.() ?? ((fine.createdAt?.seconds || 0) * 1000)
  return timeOf(b) - timeOf(a) || String(b.id || '').localeCompare(String(a.id || ''))
}

/** Mismo registro canónico en UI, cron y recuperación, independientemente del orden de la consulta. */
export function activeUniqueFines(fines = []) {
  const seen = new Set()
  return [...fines].sort(newestFirst).filter(fine => {
    if (fine.status === 'reversed') return false
    const key = fine.taskKey || fine.id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function activeFinesForTask(fines = [], taskKey) {
  return fines.filter(fine => fine.status !== 'reversed' && fine.taskKey === taskKey).sort(newestFirst)
}

/** Una nueva sanción no sobrescribe el justificante de una multa revertida. */
export function nextCleaningFineId(taskKey, fines = []) {
  const ids = new Set(fines.map(fine => fine.id))
  let id = taskKey
  let attempt = 1
  while (ids.has(id)) id = `${taskKey}_retry_${attempt++}`
  return id
}

export function fineNetAmount(fine) {
  const original = Math.round((Number(fine.amount) || 0) * 100)
  const discount = Math.round((Number(fine.approvedRecovery?.discountAmount) || 0) * 100)
  const recovered = Math.max(0, original - Math.max(0, Math.min(original, discount)))
  const cap = fine.adminAdjustment?.amountCents
  const edited = fine.reviewedAmountCents
  const capped = Number.isSafeInteger(edited) && edited >= 0
    ? edited
    : Number.isSafeInteger(cap) && cap >= 0 ? Math.min(recovered, cap) : recovered
  return Math.max(0, capped - (Number.isSafeInteger(fine.rewardDiscountCents) ? Math.max(0, fine.rewardDiscountCents) : 0)) / 100
}

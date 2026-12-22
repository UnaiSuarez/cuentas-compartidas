export const DAY_MS = 86_400_000

export function recoverySettings(penalty = {}) {
  const config = penalty.recovery || {}
  return { enabled: config.enabled !== false, extraDays: Number(config.extraDays ?? 2), discountPercent: Number(config.discountPercent ?? 50), requiresReview: config.requiresReview !== false }
}

export function validateRecoverySettings(penalty) {
  const { extraDays, discountPercent } = recoverySettings(penalty)
  if (!Number.isInteger(extraDays) || extraDays < 1 || extraDays > 365) throw new Error('El plazo de recuperación debe estar entre 1 y 365 días.')
  if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 99) throw new Error('La reducción debe ser un porcentaje entero entre 1 y 99.')
}

export function isRecoveryMinimum(item) {
  return item.recoveryRequired ?? (/^(floor|sweep|mop)$/.test(item.id) || /barrer|fregar el suelo/i.test(item.label))
}

export function timestampMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  if (typeof value?.seconds === 'number') return value.seconds * 1000
  return NaN
}

// Una sola solicitud por persona+fecha, aunque existan varias multas/zonas.
// Las condiciones y mínimos proceden de lo congelado en las multas.
export function recoveryBasis(fines) {
  if (!fines.length) return null
  const sorted = [...fines].sort((a, b) => a.id.localeCompare(b.id))
  const first = sorted[0]
  const policy = first.recoveryPolicy
  if (!policy?.enabled || !first.turnKey) return null
  if (sorted.some(fine => !fine.recoveryPolicy?.enabled || fine.turnKey !== first.turnKey
    || fine.memberId !== first.memberId || fine.recoveryPolicy.discountPercent !== policy.discountPercent
    || fine.recoveryPolicy.extraDays !== policy.extraDays
    || (fine.recoveryPolicy.requiresReview !== false) !== (policy.requiresReview !== false)
    || !Number.isFinite(timestampMillis(fine.createdAt)))) return null
  const minimumChecks = sorted.flatMap(fine => (fine.recoveryPolicy.minimumChecks || []).map(check => ({
    key: `${fine.id}:${check.id}`, fineId: fine.id, checkId: check.id, label: check.label, zoneLabel: fine.zoneLabel,
  })))
  if (!minimumChecks.length) return null
  const originalAmounts = Object.fromEntries(sorted.map(fine => [fine.id, Math.round(fine.amount * 100)]))
  if (Object.values(originalAmounts).some(cents => !Number.isSafeInteger(cents) || cents < 0)) return null
  // Repartir el redondeo del descuento del turno: dos multas de 1 céntimo
  // al 50 % reducen 1 céntimo en total, no 2 céntimos por redondear cada una.
  let running = 0, previousDiscount = 0
  const discounts = Object.fromEntries(sorted.map(fine => {
    running += originalAmounts[fine.id]
    const totalDiscount = Math.round(running * policy.discountPercent / 100)
    const discount = totalDiscount - previousDiscount
    previousDiscount = totalDiscount
    return [fine.id, discount]
  }))
  return {
    turnKey: first.turnKey, memberId: first.memberId, memberName: first.memberName, date: first.date,
    fineIds: sorted.map(fine => fine.id), originalAmounts, discounts, minimumChecks,
    discountPercent: policy.discountPercent, requiresReview: policy.requiresReview !== false,
    originalTotal: running / 100, discountTotal: previousDiscount / 100,
    deadlineMillis: Math.min(...sorted.map(fine => timestampMillis(fine.createdAt) + fine.recoveryPolicy.extraDays * DAY_MS)),
  }
}

export function validateRecoverySubmission(basis, memberId, memberIds, confirmedKeys, now) {
  if (!basis || basis.memberId !== memberId) throw new Error('Este turno no permite solicitar recuperación.')
  if (now > basis.deadlineMillis) throw new Error('El plazo para realizar y solicitar la recuperación ha terminado.')
  const voters = [...new Set(memberIds)].filter(id => id !== memberId)
  if (basis.requiresReview !== false && !voters.length) throw new Error('Hace falta otro miembro para validar la recuperación.')
  const keys = new Set(confirmedKeys)
  if (keys.size !== basis.minimumChecks.length || basis.minimumChecks.some(check => !keys.has(check.key))) {
    throw new Error('Completa y marca todos los mínimos de recuperación antes de enviarla.')
  }
  return basis.requiresReview === false ? [] : voters
}

export function voteRecovery(recovery, voterId, voterName, approved, reason = '') {
  if (recovery.status !== 'pending') throw new Error('Esta recuperación ya está resuelta.')
  if (voterId === recovery.memberId || !recovery.requiredVoterIds.includes(voterId)) throw new Error('No puedes votar esta recuperación.')
  if (recovery.approvals[voterId] || recovery.rejections[voterId]) throw new Error('Ya has votado esta recuperación.')
  if (!approved && !reason.trim()) throw new Error('Indica por qué no se han cumplido los mínimos.')
  const approvals = { ...recovery.approvals, ...(approved ? { [voterId]: voterName } : {}) }
  const rejections = { ...recovery.rejections, ...(!approved ? { [voterId]: reason.trim() } : {}) }
  return { approvals, rejections, status: !approved ? 'rejected'
    : recovery.requiredVoterIds.every(id => approvals[id]) ? 'approved' : 'pending' }
}

// El descuento es un asiento separado. Nunca se modifica fine.amount.
// Incluso al revertir después otra multa del turno se conserva el reparto
// de céntimos aprobado, sin recalcular el resto del historial.
export function attachApprovedRecoveries(fines, recoveries = []) {
  const finesById = new Map(fines.map(fine => [fine.id, fine]))
  const verified = recoveries.filter(recovery => {
    if (recovery.status !== 'approved' || !Array.isArray(recovery.fineIds) || !recovery.fineIds.length
      || new Set(recovery.fineIds).size !== recovery.fineIds.length || !Array.isArray(recovery.minimumChecks)) return false
    let total = 0, previousDiscount = 0
    const requiredKeys = []
    for (const id of [...recovery.fineIds].sort()) {
      const fine = finesById.get(id)
      if (!fine?.recoveryPolicy?.enabled || recovery.originalAmounts?.[id] !== Math.round(fine.amount * 100)) return false
      total += recovery.originalAmounts[id]
      const nextDiscount = Math.round(total * recovery.discountPercent / 100)
      const savedDiscount = recovery.discounts?.[id]
      if (recovery.retainedDiscounts) {
        const exact = recovery.originalAmounts[id] * recovery.discountPercent / 100
        if (!Number.isInteger(savedDiscount) || savedDiscount < 0 || Math.abs(savedDiscount - exact) >= 1) return false
        previousDiscount += savedDiscount
      } else {
        if (savedDiscount !== nextDiscount - previousDiscount) return false
        previousDiscount = nextDiscount
      }
      requiredKeys.push(...(fine.recoveryPolicy.minimumChecks || []).map(check => `${id}:${check.id}`))
    }
    const submittedKeys = recovery.minimumChecks.map(check => check.key)
    return requiredKeys.length > 0 && new Set(submittedKeys).size === requiredKeys.length
      && submittedKeys.length === requiredKeys.length && requiredKeys.every(key => submittedKeys.includes(key))
      && Math.round(recovery.originalTotal * 100) === total && Math.round(recovery.discountTotal * 100) === previousDiscount
  })
  return fines.map(fine => {
    const recovery = verified.find(item => item.turnKey === fine.turnKey && item.memberId === fine.memberId
      && item.status === 'approved' && item.fineIds.includes(fine.id))
    let approvedRecovery = null
    const automatic = recovery?.requiresReview === false
      && recovery.fineIds.every(id => finesById.get(id)?.recoveryPolicy?.requiresReview === false)
      && recovery.requiredVoterIds.length === 0
    const reviewed = recovery?.requiresReview !== false && fine.recoveryPolicy?.requiresReview !== false
      && recovery?.requiredVoterIds.length > 0 && !recovery.requiredVoterIds.includes(fine.memberId)
      && recovery.requiredVoterIds.every(id => recovery.approvals[id])
    // La autorización del administrador se comprueba al escribir en Firestore.
    // Se conserva después de un traspaso de administración, sin inventar votos.
    const adminValidated = recovery?.adminResolution?.by && recovery.adminResolution.byName
      && recovery.adminResolution.reason?.trim()
      && Number.isFinite(timestampMillis(recovery.adminResolution.at))
      && timestampMillis(recovery.adminResolution.at) === timestampMillis(recovery.resolvedAt)
    if (recovery && (automatic || reviewed || adminValidated) && !Object.keys(recovery.rejections).length
      && fine.recoveryPolicy?.enabled && recovery.discountPercent === fine.recoveryPolicy.discountPercent
      && timestampMillis(recovery.submittedAt) <= timestampMillis(fine.createdAt) + fine.recoveryPolicy.extraDays * DAY_MS
      && recovery.originalAmounts[fine.id] === Math.round(fine.amount * 100)) {
      const discountCents = recovery.discounts[fine.id]
      const originalCents = Math.round(fine.amount * 100)
      // El reparto completo ya se comprobó contra las multas originales.
      if (Number.isInteger(discountCents) && discountCents >= 0 && discountCents <= originalCents
        && Math.abs(discountCents - originalCents * recovery.discountPercent / 100) < 1) {
        approvedRecovery = { id: recovery.id, discountAmount: discountCents / 100, discountPercent: recovery.discountPercent, automatic,
          ...(adminValidated ? { adminResolution: recovery.adminResolution } : {}) }
      }
    }
    return { ...fine, approvedRecovery }
  })
}

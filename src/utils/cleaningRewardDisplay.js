export function rewardDate(value) {
  const date = value?.toDate?.() || (value instanceof Date ? value : null)
  return date ? date.toLocaleString('es-ES') : 'Fecha no registrada'
}
export function rewardInputDate(value) {
  const date = value?.toDate?.() || (value instanceof Date ? value : new Date())
  return date.toISOString().slice(0, 10)
}

export function rewardList(reward, reviews = [], valid = false) {
  if (reward.adminCorrection?.hidden) return 'trash'
  if (reward.status === 'pending' || reviews.some(review => review.rewardId === reward.id && review.status === 'pending')) return 'pending'
  return valid ? 'active' : 'history'
}

/** Old receipts remain visible in activity without modifying existing data. */
export function mergeRewardActivity(stored = [], rewards = [], reviews = []) {
  const result = [...stored]
  const add = (reward, type, actorId, actorName, reason, at, suffix) => {
    if (!at || stored.some(event => event.type === type && event.taskKey === reward.id && event.actorId === actorId && event.reason === reason)) return
    result.push({ id: `reward-history-${reward.id}-${suffix}`, type, taskKey: reward.id, actorId, actorName,
      assignedTo: reward.memberId, subjectName: reward.memberName, zoneLabel: reward.label, reason, createdAt: at,
      date: reward.week || rewardInputDate(at) })
  }
  for (const reward of rewards) {
    const original = reward.originalRecord ? { ...reward.originalRecord, id: reward.id } : reward
    const createdType = reward.kind === 'extra' ? 'reward_submitted' : 'reward_streak'
    if (reward.kind !== 'manual' && !stored.some(event => event.taskKey === reward.id && event.type === createdType))
      add(original, createdType, original.memberId, original.memberName, original.note || 'Bonificación registrada.', original.createdAt, 'created')
    if (reward.resolution && !stored.some(event => event.taskKey === reward.id && ['reward_approved','reward_rejected'].includes(event.type)))
      add(reward, reward.status === 'rejected' ? 'reward_rejected' : 'reward_approved', reward.resolution.by, reward.resolution.byName, reward.resolution.reason, reward.resolution.at, 'resolution')
    if (reward.revocation && !stored.some(event => event.taskKey === reward.id && ['reward_review_resolved','reward_streak_invalidated'].includes(event.type)))
      add(reward,'reward_withdrawn',reward.revocation.by,reward.revocation.byName,reward.revocation.reason,reward.revocation.at,'revoked')
    for (const [index, entry] of (reward.adminHistory || []).entries())
      if (!stored.some(event => event.taskKey === reward.id && event.type === 'reward_corrected')) add(reward,'reward_corrected',entry.by,entry.byName,entry.reason,entry.at,`edit-${index}`)
    for (const review of reviews.filter(item => item.rewardId === reward.id)) {
      add(reward,'reward_disputed',review.by,review.byName,review.reason,review.at,`${review.id}-created`)
      const history = review.reviewHistory?.length ? review.reviewHistory : review.resolution ? [review.resolution] : []
      for (const [index, entry] of history.entries()) add(reward,'reward_review_resolved',entry.by,entry.byName,entry.reason,entry.at,`${review.id}-${index}`)
    }
  }
  const time = value => value?.toMillis?.() ?? value?.getTime?.() ?? 0
  return result.sort((a,b) => time(b.createdAt)-time(a.createdAt) || String(b.id).localeCompare(String(a.id)))
}

const DAY_MS = 86_400_000

// UTC is used to encode calendar dates as integers, not to interpret a local clock.
export const scheduleDay = date => Date.parse(`${date}T00:00:00Z`) / DAY_MS
const dateKey = day => new Date(day * DAY_MS).toISOString().slice(0, 10)

export function readCleaningSchedule(documents) {
  const owners = new Map()
  const owner = uid => {
    if (!owners.has(uid)) owners.set(uid, { preferred: new Map(), moves: {}, weeklyMoves: {} })
    return owners.get(uid)
  }
  // Keep the original format readable for groups that tried the preview.
  for (const { id, ...record } of documents) {
    if (record.kind) continue
    const schedule = owner(id)
    for (const entry of record.preferred || []) schedule.preferred.set(entry.from, entry.day)
    Object.assign(schedule.moves, record.moves)
  }
  for (const record of documents) {
    if (!record.uid || !Number.isInteger(record.week)) continue
    const schedule = owner(record.uid)
    const week = dateKey(record.week)
    if (record.kind === 'preferred') schedule.preferred.set(week, record.day)
    if (record.kind === 'move') {
      schedule.weeklyMoves[week] = record.moved ? dateKey(record.day) : null
    }
  }
  return Object.fromEntries([...owners].map(([uid, schedule]) => [uid, {
    moves: schedule.moves,
    weeklyMoves: schedule.weeklyMoves,
    preferred: [...schedule.preferred].sort(([a], [b]) => a.localeCompare(b))
      .map(([from, day]) => ({ from, day })),
  }]))
}

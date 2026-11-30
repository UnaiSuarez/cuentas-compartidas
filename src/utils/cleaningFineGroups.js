import { activeUniqueFines, fineNetAmount } from './cleaningFines.js'

/** Solo agrupa la presentación: mantiene registros, importes y anulaciones. */
export function groupFinesByDate(fines = []) {
  const visible = [...activeUniqueFines(fines), ...fines.filter(fine => fine.status === 'reversed')]
  const days = new Map()
  for (const fine of visible) {
    const date = fine.date || (fine.taskKey?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]) || ''
    if (!days.has(date)) days.set(date, { date, members: new Map(), totalCents: 0, activeCount: 0 })
    const day = days.get(date)
    const memberId = fine.memberId || `unknown-${fine.id}`
    if (!day.members.has(memberId)) day.members.set(memberId, { memberId, memberName: fine.memberName || 'Miembro sin nombre', fines: [], totalCents: 0, activeCount: 0 })
    const member = day.members.get(memberId)
    const cents = fine.status === 'reversed' ? 0 : Math.round(fineNetAmount(fine) * 100)
    member.fines.push(fine)
    member.totalCents += cents
    day.totalCents += cents
    if (fine.status !== 'reversed') { member.activeCount++; day.activeCount++ }
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date)).map(day => ({
    ...day, total: day.totalCents / 100,
    members: [...day.members.values()].sort((a, b) => a.memberName.localeCompare(b.memberName, 'es')).map(member => ({
      ...member, total: member.totalCents / 100,
      fines: member.fines.sort((a, b) => (a.zoneLabel || '').localeCompare(b.zoneLabel || '', 'es') || a.id.localeCompare(b.id)),
    })),
  }))
}

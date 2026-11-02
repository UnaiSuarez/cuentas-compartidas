import assert from 'node:assert/strict'
import test from 'node:test'
import { cleaningFineSnapshot, checkUnitAmount, previousMissedTurns } from '../src/utils/cleaningPenalty.js'
import { nextCleaningFineId } from '../src/utils/cleaningFines.js'
import { calculateBalances } from '../src/utils/calculateSettlement.js'

const members = [{ id: 'a' }, { id: 'b' }]
const checklist = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, label: `Check ${i}` }))
const settings = {
  startDate: '2026-10-01', activeDays: [1, 2, 3, 4, 5, 6, 7], mode: 'manual', graceDays: 0,
  zones: [{ id: 'kitchen', label: 'Cocina', checklist }, { id: 'bathroom', label: 'Baño', checklist }],
  penalty: { fineAmount: 2, escalationMode: 'add', escalationValue: 1 },
}
const task = (date, slotId, status, assignedTo = 'a') => ({ date, slotId, zoneLabel: slotId, status, assignedTo })
const history = tasks => Object.fromEntries(tasks.map(item => [`${item.date}_${item.slotId}`, item]))
const slot = { date: '2026-11-01', slotId: 'kitchen', taskKey: '2026-11-01_kitchen', zoneLabel: 'Cocina', checklist }

test('10 checks, 7 hechos: 3 × 2 € = 6 €, con desglose congelado', () => {
  const partial = { ...task(slot.date, slot.slotId, 'missed'), checklistItems: checklist,
    checklist: Object.fromEntries(checklist.slice(0, 7).map(item => [item.id, { checked: true }])) }
  const fine = cleaningFineSnapshot(slot, 'a', settings, members, history([partial]), '2026-11-02')
  assert.equal(fine.amount, 6)
  assert.equal(fine.pendingCount, 3)
  assert.equal(fine.totalChecks, 10)
  assert.deepEqual(fine.pendingChecks.map(item => item.id), ['7', '8', '9'])
  const changed = { ...settings, zones: [{ id: 'kitchen', checklist: [{ id: 'new', label: 'Nuevo' }] }] }
  assert.equal(cleaningFineSnapshot({ ...slot, checklist: undefined }, 'a', changed, members, history([partial]), '2026-11-02').amount, 6)
})

test('la reincidencia cruza zonas y cuenta una vez por fecha, no por check ni por zona', () => {
  const tasks = history([
    task('2026-10-28', 'kitchen', 'missed'), task('2026-10-28', 'bathroom', 'missed'),
    task('2026-10-29', 'bathroom', 'missed'), task('2026-10-30', 'kitchen', 'missed', 'b'),
  ])
  const fine = cleaningFineSnapshot(slot, 'a', settings, members, tasks, '2026-11-02')
  assert.equal(fine.offenseNumber, 3)
  assert.equal(fine.unitAmount, 4)
  assert.equal(fine.amount, 40)
})

test('completar todo el turno reinicia; completar solo una zona no', () => {
  const tasks = history([
    task('2026-10-28', 'kitchen', 'missed'),
    task('2026-10-29', 'kitchen', 'done'), task('2026-10-29', 'bathroom', 'missed'),
  ])
  assert.equal(previousMissedTurns('a', slot.date, settings, members, tasks, '2026-11-02'), 2)
  tasks['2026-10-29_bathroom'].status = 'done'
  assert.equal(cleaningFineSnapshot(slot, 'a', settings, members, tasks, '2026-11-02').unitAmount, 2)
})

test('un turno justificado no aumenta ni reinicia la racha, y respeta el margen', () => {
  const tasks = history([task('2026-10-28', 'kitchen', 'missed'), task('2026-10-29', 'bathroom', 'excused'),
    task('2026-10-31', 'bathroom', 'pending')])
  assert.equal(previousMissedTurns('a', slot.date, { ...settings, graceDays: 2 }, members, tasks, '2026-11-02'), 1)
})

test('multiplicación, suma, céntimos y validación de importes', () => {
  assert.deepEqual([1, 2, 3].map(n => checkUnitAmount({ fineAmount: 2, escalationMode: 'multiply', escalationValue: 2 }, n)), [2, 4, 8])
  assert.equal(checkUnitAmount({ fineAmount: 0.1, escalationMode: 'add', escalationValue: 0.2 }, 2), 0.3)
  assert.equal(checkUnitAmount({ fineAmount: 2 }, 10), 2)
  assert.throws(() => checkUnitAmount({ fineAmount: -1 }))
  assert.throws(() => checkUnitAmount({ fineAmount: 2, escalationMode: 'multiply', escalationValue: 0.5 }))
  assert.throws(() => checkUnitAmount({ fineAmount: 2, escalationMode: 'multiply', escalationValue: 100 }, 1000))
})

test('sin checks pendientes no hay multa; las fechas futuras no alteran la racha', () => {
  const tasks = history([{ ...task(slot.date, slot.slotId, 'pending'), checklist: Object.fromEntries(checklist.map(item => [item.id, { checked: true }])) },
    task('2026-12-01', 'kitchen', 'missed')])
  assert.equal(cleaningFineSnapshot(slot, 'a', settings, members, tasks, '2026-11-02'), null)
  assert.equal(previousMissedTurns('a', slot.date, settings, members, tasks, '2026-11-02'), 0)
})

test('el precio ya fijado para un turno se conserva en otra zona aunque cambien los ajustes', () => {
  const priced = { policyVersion: 2, status: 'active', turnKey: '2026-11-01_a', unitAmount: 3,
    baseAmount: 2, escalationMode: 'add', escalationValue: 1, offenseNumber: 2 }
  const fine = cleaningFineSnapshot(slot, 'a', { ...settings, penalty: { fineAmount: 100 } }, members, {}, '2026-11-02', [priced])
  assert.equal(fine.amount, 30)
  assert.equal(fine.offenseNumber, 2)
})

test('una nueva multa conserva el registro de las anteriores revertidas', () => {
  assert.equal(nextCleaningFineId('task', [{ id: 'task', status: 'reversed' }]), 'task_retry_1')
})

test('cambiar precio y progresión no recalcula multas registradas ni multas antiguas', () => {
  const recorded = { ...cleaningFineSnapshot(slot, 'a', settings, members, {}, '2026-11-02'), id: 'recorded', memberId: 'a', status: 'active' }
  const legacy = { id: 'legacy', memberId: 'a', amount: 4.5, taskKey: 'old-task', status: 'active' }
  const fines = [recorded, legacy]
  const original = structuredClone(fines)
  const newSettings = { ...settings, penalty: { fineAmount: 10, escalationMode: 'multiply', escalationValue: 3 } }
  const nextSlot = { ...slot, date: '2026-11-03', taskKey: '2026-11-03_kitchen' }
  const nextFine = cleaningFineSnapshot(nextSlot, 'a', newSettings, members, {}, '2026-11-04', fines)
  assert.equal(nextFine.amount, 100)
  assert.deepEqual(fines, original)
  assert.equal(calculateBalances([], members, fines).a, -24.5)
  assert.equal(calculateBalances([], members, [...fines, { ...nextFine, memberId: 'a' }]).a, -124.5)
})

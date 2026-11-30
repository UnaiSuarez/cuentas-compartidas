import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DAY_MS, recoverySettings, validateRecoverySettings, isRecoveryMinimum, recoveryBasis,
  validateRecoverySubmission, voteRecovery, attachApprovedRecoveries,
} from '../src/utils/cleaningRecovery.js'
import { cleaningFineSnapshot, previousMissedTurns } from '../src/utils/cleaningPenalty.js'
import { fineNetAmount, activeUniqueFines } from '../src/utils/cleaningFines.js'
import { calculateBalances, calculateBalanceBreakdown, calculateGroupSummary } from '../src/utils/calculateSettlement.js'

const now = Date.parse('2026-11-02T12:00:00Z')
const members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const settings = { mode: 'manual', zones: [], activeDays: [], penalty: { fineAmount: 2 } }
const fine = (id = 'f1', amount = 12) => ({
  id, amount, policyVersion: 2, memberId: 'a', memberName: 'Ana', status: 'active',
  turnKey: '2026-11-01_a', date: '2026-11-01', taskKey: `2026-11-01_${id}`, zoneLabel: 'Cocina', createdAt: new Date(now),
  recoveryPolicy: { enabled: true, extraDays: 2, discountPercent: 50, minimumChecks: [{ id: 'floor', label: 'Barrer y fregar' }] },
})
function request(fines = [fine()]) {
  const { deadlineMillis, ...basis } = recoveryBasis(fines)
  return { ...basis, id: basis.turnKey, deadlineAt: new Date(deadlineMillis), submittedAt: new Date(now + DAY_MS),
    requiredVoterIds: ['b', 'c'], approvals: {}, rejections: {}, status: 'pending' }
}

test('recuperación por defecto: dos días y 50 %, con mínimos de suelo y configuración válida', () => {
  assert.deepEqual(recoverySettings(), { enabled: true, extraDays: 2, discountPercent: 50, requiresReview: true })
  assert.equal(isRecoveryMinimum({ id: 'floor', label: 'Suelo' }), true)
  assert.equal(isRecoveryMinimum({ id: 'dishes', label: 'Fregar los platos' }), false)
  assert.equal(isRecoveryMinimum({ id: 'floor', label: 'Suelo', recoveryRequired: false }), false)
  assert.throws(() => validateRecoverySettings({ recovery: { extraDays: 0 } }))
  assert.throws(() => validateRecoverySettings({ recovery: { discountPercent: 100 } }))
})

test('solo se recuperan mínimos pendientes: un check ya hecho no se reutiliza', () => {
  const slot = { date: '2026-11-01', slotId: 'kitchen', taskKey: '2026-11-01_kitchen', zoneLabel: 'Cocina',
    checklist: [{ id: 'sweep', label: 'Barrer' }, { id: 'mop', label: 'Fregar suelo' }, { id: 'dishes', label: 'Platos' }] }
  const tasks = { [slot.taskKey]: { status: 'missed', checklist: { sweep: { checked: true } } } }
  const snapshot = cleaningFineSnapshot(slot, 'a', settings, members, tasks, '2026-11-02')
  assert.deepEqual(snapshot.recoveryPolicy.minimumChecks.map(check => check.id), ['mop'])
  assert.equal(snapshot.recoveryPolicy.extraDays, 2)
  assert.equal(snapshot.recoveryPolicy.discountPercent, 50)
})

test('una solicitud agrupa el turno, congela el plazo más temprano y exige todos los mínimos', () => {
  const basis = recoveryBasis([fine(), { ...fine('f2', 6), createdAt: new Date(now + 60_000) }])
  assert.equal(basis.originalTotal, 18)
  assert.equal(basis.discountTotal, 9)
  assert.equal(basis.deadlineMillis, now + 2 * DAY_MS)
  const keys = basis.minimumChecks.map(check => check.key)
  assert.deepEqual(validateRecoverySubmission(basis, 'a', ['a', 'b', 'c'], keys, now + DAY_MS), ['b', 'c'])
  assert.throws(() => validateRecoverySubmission(basis, 'b', ['a', 'b'], keys, now), /no permite/)
  assert.throws(() => validateRecoverySubmission(basis, 'a', ['a'], keys, now), /otro miembro/)
  assert.throws(() => validateRecoverySubmission(basis, 'a', ['a', 'b'], keys.slice(1), now), /todos los mínimos/)
  assert.throws(() => validateRecoverySubmission(basis, 'a', ['a', 'b'], keys, now + 2 * DAY_MS + 1), /terminado/)
})

test('no hay descuento pendiente ni con una sola aprobación; no hay autovoto ni voto doble', () => {
  const r = request()
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine()], [r])[0]), 12)
  assert.throws(() => voteRecovery(r, 'a', 'Ana', true), /No puedes votar/)
  assert.throws(() => voteRecovery(r, 'outsider', 'Otro', true), /No puedes votar/)
  const voted = { ...r, ...voteRecovery(r, 'b', 'Bea', true) }
  assert.equal(voted.status, 'pending')
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine()], [voted])[0]), 12)
  assert.throws(() => voteRecovery(voted, 'b', 'Bea', true), /Ya has votado/)
})

test('aprobación unánime: original 12, descuento 6 y saldo final 6, sin cambiar racha ni original', () => {
  const original = fine()
  let r = request()
  r = { ...r, ...voteRecovery(r, 'b', 'Bea', true) }
  r = { ...r, ...voteRecovery(r, 'c', 'Carlos', true) }
  const effective = attachApprovedRecoveries([original], [r])
  assert.equal(original.amount, 12)
  assert.equal(effective[0].approvedRecovery.discountAmount, 6)
  assert.equal(fineNetAmount(effective[0]), 6)
  assert.equal(calculateBalances([], members, effective).a, -6)
  assert.equal(calculateBalanceBreakdown([], members, effective).userBreakdowns.a.fines, 6)
  assert.equal(calculateGroupSummary([], members, effective).fondoMultas, 6)
  const tasks = { '2026-11-01_kitchen': { date: '2026-11-01', slotId: 'kitchen', status: 'missed', assignedTo: 'a' } }
  assert.equal(previousMissedTurns('a', '2026-11-03', settings, members, tasks, '2026-11-03'), 1)
})

test('una objeción con motivo deja la multa íntegra y cierra la revisión', () => {
  const r = request()
  assert.throws(() => voteRecovery(r, 'b', 'Bea', false, '  '), /Indica por qué/)
  const rejected = { ...r, ...voteRecovery(r, 'b', 'Bea', false, 'El suelo sigue sucio') }
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine()], [rejected])[0]), 12)
  assert.throws(() => voteRecovery(rejected, 'c', 'Carlos', true), /resuelta/)
})

test('no se admiten recuperaciones tardías, falsamente aprobadas o de otra persona', () => {
  const r = { ...request(), status: 'approved', approvals: { b: 'Bea', c: 'Carlos' } }
  for (const invalid of [
    { ...r, submittedAt: new Date(now + 3 * DAY_MS) },
    { ...r, requiredVoterIds: ['a'], approvals: { a: 'Ana' } },
    { ...r, memberId: 'b' },
    { ...r, discounts: { f1: 12 } },
    { ...r, approvals: {} },
  ]) assert.equal(fineNetAmount(attachApprovedRecoveries([fine()], [invalid])[0]), 12)
})

test('el redondeo es por turno y revertir otra multa no recalcula descuentos ya aprobados', () => {
  const fines = [fine('f1', 0.01), fine('f2', 0.01)]
  const r = { ...request(fines), status: 'approved', approvals: { b: 'Bea', c: 'Carlos' } }
  assert.equal(r.discountTotal, 0.01)
  assert.equal(attachApprovedRecoveries(fines, [r]).reduce((sum, item) => sum + fineNetAmount(item), 0), 0.01)
  const reversed = [{ ...fines[0], status: 'reversed' }, fines[1]]
  const final = activeUniqueFines(attachApprovedRecoveries(reversed, [r]))
  assert.equal(final.length, 1)
  assert.equal(final[0].approvedRecovery.discountAmount, r.discounts.f2 / 100)
})

test('las multas antiguas no obtienen descuentos retroactivos ni cambian por los ajustes nuevos', () => {
  const legacy = { ...fine(), recoveryPolicy: undefined }
  assert.equal(recoveryBasis([legacy]), null)
  const r = { ...request(), status: 'approved', approvals: { b: 'Bea', c: 'Carlos' } }
  assert.equal(fineNetAmount(attachApprovedRecoveries([legacy], [r])[0]), 12)
  const otherSettings = { ...settings, penalty: { recovery: { extraDays: 20, discountPercent: 90 } } }
  assert.equal(recoveryBasis([fine()]).discountPercent, 50)
  assert.equal(otherSettings.penalty.recovery.discountPercent, 90)
})

test('los duplicados históricos eligen la misma multa para saldo y recuperación en cualquier orden', () => {
  const older = { ...fine('older', 8), taskKey: '2026-11-01_kitchen', createdAt: new Date(now - DAY_MS) }
  const newer = { ...fine('newer', 12), taskKey: '2026-11-01_kitchen', createdAt: new Date(now) }
  for (const order of [[older, newer], [newer, older]]) {
    const canonical = activeUniqueFines(order)
    assert.deepEqual(canonical.map(item => item.id), ['newer'])
    assert.equal(recoveryBasis(canonical).originalTotal, 12)
  }
})

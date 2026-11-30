import assert from 'node:assert/strict'
import test from 'node:test'
import { groupFinesByDate } from '../src/utils/cleaningFineGroups.js'
import { activeUniqueFines, fineNetAmount } from '../src/utils/cleaningFines.js'

test('agrupa por fecha y persona conservando zonas, ajustes, recuperación y anulaciones', () => {
  const records = [
    {id:'k',date:'2026-11-27',memberId:'a',memberName:'Ana',zoneLabel:'Cocina',taskKey:'27_k',amount:12,status:'active',approvedRecovery:{discountAmount:6}},
    {id:'b',date:'2026-11-27',memberId:'a',memberName:'Ana',zoneLabel:'Baño',taskKey:'27_b',amount:8,status:'active',adminAdjustment:{amountCents:300}},
    {id:'r',date:'2026-11-27',memberId:'a',memberName:'Ana',zoneLabel:'Pasillo',taskKey:'27_r',amount:5,status:'reversed'},
    {id:'c',date:'2026-11-27',memberId:'b',memberName:'Bea',zoneLabel:'Salón',taskKey:'27_c',amount:4,status:'active'},
    {id:'old',date:'2026-11-20',memberId:'a',memberName:'Ana',amount:10,status:'active'},
  ]
  const before = structuredClone(records)
  const groups = groupFinesByDate(records)
  assert.deepEqual(groups.map(day => day.date), ['2026-11-27','2026-11-20'])
  assert.equal(groups[0].total, 13)
  assert.equal(groups[0].members.length, 2)
  assert.equal(groups[0].members[0].total, 9)
  assert.equal(groups[0].members[0].fines.length, 3)
  assert.equal(groups.reduce((sum, day) => sum + day.total, 0), activeUniqueFines(records).reduce((sum, fine) => sum + fineNetAmount(fine), 0))
  assert.deepEqual(records, before)
})

test('no multiplica duplicados canónicos, conserva días anulados y separa fechas sin datos', () => {
  const records = [
    {id:'old',date:'2026-11-30',taskKey:'same',memberId:'a',amount:10,status:'active',createdAt:new Date(1)},
    {id:'new',date:'2026-11-30',taskKey:'same',memberId:'a',amount:2,status:'active',createdAt:new Date(2)},
    {id:'void',date:'2026-11-29',memberId:'a',amount:5,status:'reversed'},
    {id:'legacy',taskKey:'2026-11-28_day',memberId:'a',amount:3,status:'active'},
    {id:'unknown',amount:1,status:'active'},
  ]
  const groups = groupFinesByDate(records)
  assert.equal(groups[0].total, 2)
  assert.equal(groups[0].members[0].fines.length, 1)
  assert.equal(groups[1].total, 0)
  assert.equal(groups[1].activeCount, 0)
  assert.equal(groups[2].date, '2026-11-28')
  assert.equal(groups[3].date, '')
  assert.deepEqual(groupFinesByDate(), [])
})

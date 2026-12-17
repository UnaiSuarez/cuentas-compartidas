import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_EXTRA_TASKS, allocateReward, attachCleaningRewards, streakCandidates, rewardIsValid } from '../src/utils/cleaningRewards.js'
import { fineNetAmount } from '../src/utils/cleaningFines.js'
const fine = { id: 'f', taskKey: 'old', amount: 20, memberId: 'a', status: 'active', date: '2026-10-01' }
const members = [{ id: 'a', name: 'Ana' }]
const cleaning = { mode: 'manual', activeDays: [], zones: [], startDate: '2026-11-02' }
const task = date => ({ date, slotId: 'oven', zoneLabel: 'Cocina', assignedTo: 'a', status: 'done', doneAt: new Date(`${date}T12:00:00Z`) })
const policy = { streak: { enabled: true, startsOn: '2026-11-02', version: 'v1', weeks: 2, amountCents: 500 } }

test('seis tareas con criterios; compensación limitada a deuda, sin sobrante ni negativos', () => {
  assert.equal(DEFAULT_EXTRA_TASKS.length, 6)
  assert.ok(DEFAULT_EXTRA_TASKS.every(item => item.description && item.amountCents > 0))
  assert.equal(DEFAULT_EXTRA_TASKS.at(-1).id, 'dishwasher')
  assert.deepEqual(allocateReward([], 'a', 500), { allocations: {}, appliedCents: 0 })
  assert.deepEqual(allocateReward([{ ...fine, amount: 3 }], 'a', 500), { allocations: { f: 300 }, appliedCents: 300 })
  const reward = { id:'r', kind:'extra', status:'approved', label:'Horno', allocations:{ f:300 } }
  const attached = attachCleaningRewards([{...fine, amount:3},{...fine,id:'future',taskKey:'future',amount:10}], [reward])
  assert.equal(fineNetAmount(attached[0]), 0)
  assert.equal(fineNetAmount(attached[1]), 10)
})

test('realizaciones repetidas descuentan poco a poco; aprobación y retirada restauran deuda sin tocar original', () => {
  const rewards = [1,2,3,4,5].map(n => ({id:`r${n}`,kind:'extra',status:'approved',allocations:{f:500}}))
  for (let i=1;i<=5;i++) assert.equal(fineNetAmount(attachCleaningRewards([fine],rewards.slice(0,i))[0]), Math.max(0,20-5*i))
  rewards[0].status = 'revoked'
  rewards[1].status = 'pending'
  assert.equal(fineNetAmount(attachCleaningRewards([fine],rewards.slice(0,3))[0]),15)
  assert.equal(fine.amount,20)
  const adjusted = {...fine,adminAdjustment:{amountCents:1000},approvedRecovery:{discountAmount:5}}
  assert.equal(fineNetAmount(attachCleaningRewards([adjusted],[rewards[2]])[0]),5)
})

test('rachas: semanas sin tareas neutrales, todas las zonas requeridas y semana abierta excluida', () => {
  const tasks=[task('2026-11-03'),task('2026-11-17'),task('2026-11-24')]
  const candidates=streakCandidates(policy,cleaning,members,tasks,'2026-11-25')
  assert.equal(candidates.length,1)
  assert.equal(candidates[0].week,'2026-11-16')
  assert.equal(candidates[0].basis.length,2)
  assert.equal(streakCandidates(policy,cleaning,members,tasks,'2026-11-25',[{...fine,date:'2026-11-17'}]).length,0)
  const missed={...task('2026-11-10'),status:'missed'}
  assert.equal(streakCandidates(policy,cleaning,members,[...tasks,missed],'2026-11-25').length,0)
  const pendingZone={...task('2026-11-17'),slotId:'bathroom',status:'pending'}
  assert.equal(streakCandidates(policy,cleaning,members,[...tasks,pendingZone],'2026-11-25').length,0)
})

test('tras perder una racha puede ganar otra con semanas posteriores, sin reusar la bonificación invalidada', () => {
  const tasks=['2026-11-03','2026-11-10','2026-11-17','2026-11-24'].map(task)
  const before=streakCandidates(policy,cleaning,members,tasks,'2026-11-30')
  assert.equal(before.length,2)
  tasks[0].status='missed'
  const after=streakCandidates(policy,cleaning,members,tasks,'2026-11-30')
  assert.equal(after.length,1)
  assert.notEqual(after[0].id,before.find(item=>item.week===after[0].week)?.id)
})

test('corregir un check invalida descuentos dependientes; rehacer después no recupera la bonificación antigua', () => {
  const tasks=[task('2026-11-03'),task('2026-11-17')]
  const candidate=streakCandidates(policy,cleaning,members,tasks,'2026-11-23')[0]
  assert.ok(candidate)
  const reward={...candidate,status:'approved',allocations:{f:500}}
  assert.equal(rewardIsValid(reward,tasks),true)
  assert.equal(fineNetAmount(attachCleaningRewards([fine],[reward],tasks)[0]),15)
  tasks[0].status='pending'
  assert.equal(fineNetAmount(attachCleaningRewards([fine],[reward],tasks)[0]),20)
  tasks[0].status='done';tasks[0].doneAt=new Date('2026-11-24T12:00:00Z')
  assert.equal(rewardIsValid(reward,tasks),false)
})

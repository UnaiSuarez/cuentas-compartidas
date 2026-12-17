import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeRewardActivity, rewardList } from '../src/utils/cleaningRewardDisplay.js'
import { streakProgress } from '../src/utils/cleaningRewards.js'

test('las listas separan pendientes, activos, historial y papelera sin contar dudas de eliminadas', () => {
  const reward={id:'r',status:'approved'}
  const review={rewardId:'r',status:'pending'}
  assert.equal(rewardList(reward,[],true),'active')
  assert.equal(rewardList(reward,[review],true),'pending')
  assert.equal(rewardList({...reward,status:'revoked'},[],false),'history')
  assert.equal(rewardList({...reward,adminCorrection:{hidden:true}},[review],false),'trash')
  assert.equal(rewardList({...reward,status:'pending'},[],false),'pending')
})

test('actividad histórica con fechas, persona y retirada; no duplica operaciones que ya tienen evento real', () => {
  const at=new Date('2026-12-17T10:00:00Z')
  const reward={id:'old',kind:'extra',label:'Horno',memberId:'a',memberName:'Ana',note:'Trabajo completo',createdAt:at,status:'revoked',resolution:{by:'admin',byName:'Admin',reason:'Comprobado',at},revocation:{by:'admin',byName:'Admin',reason:'Quedaban restos',at}}
  const rows=mergeRewardActivity([], [reward])
  assert.equal(rows.length,3)
  assert.equal(rows.find(row=>row.type==='reward_withdrawn').createdAt,at)
  assert.ok(rows.every(row=>row.subjectName==='Ana'))
  const stored=[{id:'real',type:'reward_submitted',taskKey:'old',actorId:'a',actorName:'Ana',reason:'Trabajo completo',createdAt:at}]
  assert.equal(mergeRewardActivity(stored,[reward]).filter(row=>row.type==='reward_submitted').length,1)
})

test('progreso por persona: semanas asignadas completas y siguiente bonificación', () => {
  const settings={streak:{enabled:true,startsOn:'2026-11-02',version:'v',weeks:3,amountCents:500}}
  const cleaning={mode:'manual',activeDays:[],zones:[],startDate:'2026-11-02'}
  const members=[{id:'a',name:'Ana'},{id:'b',name:'Bea'}]
  const tasks=['2026-11-03','2026-11-17'].map(date=>({date,slotId:'kitchen',assignedTo:'a',status:'done'}))
  const progress=streakProgress(settings,cleaning,members,tasks,'2026-11-23')
  assert.deepEqual(progress.find(row=>row.memberId==='a'),{memberId:'a',completed:2,remaining:1})
  assert.deepEqual(progress.find(row=>row.memberId==='b'),{memberId:'b',completed:0,remaining:3})
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { disputedChecklist } from '../src/utils/cleaningCheckDisputes.js'
import { cleaningFineSnapshot } from '../src/utils/cleaningPenalty.js'
import { includeOutstandingCheckDisputes } from '../src/utils/calculateCleaningRotation.js'
const items = [{id:'floor',label:'Barrer y fregar'},{id:'sink',label:'Fregadero'},{id:'trash',label:'Basura'}]

test('cuestionar un check antiguo conserva hechos los demás y solo multa ese check', () => {
  const task = {status:'done',date:'2026-10-01',assignedTo:'a'}
  const result = disputedChecklist(task, items, ['floor'], 'El suelo sigue sucio')
  assert.equal(result.checklist.floor.checked, false)
  assert.equal(result.checklist.sink.checked, true)
  assert.equal(result.checklist.trash.checked, true)
  assert.equal(task.status, 'done')
  const snapshot = cleaningFineSnapshot({date:task.date,slotId:'kitchen',zoneLabel:'Cocina',taskKey:'2026-10-01_kitchen',task:{...task,...result,status:'missed'}}, 'a',
    {mode:'manual',zones:[],activeDays:[],penalty:{fineAmount:2}}, [{id:'a'}], {}, '2026-12-01')
  assert.equal(snapshot.pendingCount, 1)
  assert.equal(snapshot.amount, 2)
  assert.deepEqual(snapshot.pendingChecks.map(item=>item.id), ['floor'])
})

test('usa el checklist congelado, preserva autores y rechaza selecciones inválidas', () => {
  const task = {status:'done',checklistItems:items,checklist:{sink:{checked:true,checkedBy:'a'}}}
  const result = disputedChecklist(task, [{id:'new',label:'Otro'}], ['floor','trash'], 'Dos pasos sin hacer')
  assert.equal(result.checklist.sink.checkedBy, 'a')
  assert.deepEqual(result.checks.map(item=>item.id), ['floor','trash'])
  assert.throws(()=>disputedChecklist(task, items, ['new'],'Motivo'), /válido/)
  assert.throws(()=>disputedChecklist(task, items, [],'Motivo'), /válido/)
  assert.throws(()=>disputedChecklist(task, items, ['floor'],'  '), /motivo/)
  assert.throws(()=>disputedChecklist({...task,status:'missed'}, items, ['floor'],'Motivo'), /ya no/)
})

test('revisa y reintenta disputas antiguas fuera de los 14 días sin duplicar fechas', () => {
  const tasks = {old:{date:'2026-10-01',slotId:'kitchen',zoneLabel:'Cocina',assignedTo:'a',status:'missed',finePending:true,checkDispute:{by:'admin'}},
    future:{date:'2027-01-01',status:'pending',checkDispute:{by:'admin'}}}
  const days = includeOutstandingCheckDisputes([], {mode:'manual',zones:[],activeDays:[]}, [{id:'a'}], tasks, '2026-12-01')
  assert.equal(days.length, 1)
  assert.equal(days[0].slots[0].task.finePending, true)
  assert.equal(includeOutstandingCheckDisputes(days,{mode:'manual',zones:[],activeDays:[]},[{id:'a'}],tasks,'2026-12-01').length,1)
})

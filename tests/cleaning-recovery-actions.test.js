import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { DAY_MS, attachApprovedRecoveries } from '../src/utils/cleaningRecovery.js'
import { fineNetAmount } from '../src/utils/cleaningFines.js'
import { scheduleDay } from '../src/utils/cleaningSchedule.js'

const source = `
  export const doc = (base, ...parts) => {
    if(parts.length) return {path:parts.join('/'),id:parts.at(-1)};
    const id=base.path.endsWith('/cleaningRewards')?'reward-'+(globalThis.recoveryFixture.sequence=(globalThis.recoveryFixture.sequence||0)+1):'generated';
    return {path:base.path+'/'+id,id};
  };
  export const collection = doc;
  export const getDocs = async ref => ({docs: [...globalThis.recoveryFixture.documents.keys()]
    .filter(key => key.startsWith(ref.path + '/') && key.split('/').length === ref.path.split('/').length + 1)
    .map(key => globalThis.recoveryFixture.snapshot(key))});
  export const serverTimestamp = () => new Date(globalThis.recoveryFixture.clock);
  export const deleteField = () => null;
  export const Timestamp = {fromMillis: value => new Date(value)};
  export const runTransaction = async (_, callback) => {
    const writes = [];
    const result = await callback({
      get: async ref => globalThis.recoveryFixture.snapshot(ref.path),
      set: (ref, value) => writes.push([ref.path, value]),
      update: (ref, value) => writes.push([ref.path, {...globalThis.recoveryFixture.documents.get(ref.path), ...value}]),
    });
    for (const [path, value] of writes) globalThis.recoveryFixture.documents.set(path, value);
    return result;
  };
`
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier === 'firebase/firestore' ? { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true } : nextResolve(specifier, context)
} })
const { submitCleaningRecovery, reviewCleaningRecovery, approveCleaningRecoveryAsAdmin } = await import('../src/utils/cleaningRecoveryActions.js')
const { adjustCleaningFine } = await import('../src/utils/cleaningFineAdjustments.js')
const { disputeCleaningChecks, reportCleaningChecks, resolveCleaningCheckReview } = await import('../src/utils/cleaningCheckDisputes.js')
const { submitExtraTask, reviewExtraTask, disputeExtraTask, resolveExtraDispute, saveRewardSettings, syncStreakRewards, correctCleaningReward } = await import('../src/utils/cleaningRewardActions.js')
const { attachCleaningRewards, defaultRewardSettings } = await import('../src/utils/cleaningRewards.js')
hooks.deregister()
const now = Date.parse('2026-11-02T12:00:00Z')
const turnKey = '2026-11-01_a'
const recoveryPath = `groups/home/cleaningRecoveries/${turnKey}`

test('eliminar cancela el descuento, permite repetir la tarea y recuperar el registro sin crédito automático', async t => {
  const {documents}=fixture(t)
  documents.get('groups/home').createdBy='b'
  const admin={id:'b',name:'Bea'}, actor={id:'a',name:'Ana'}
  await saveRewardSettings({},'home',admin,defaultRewardSettings())
  const id=await submitExtraTask({},'home',actor,'oven','Horno completado')
  await reviewExtraTask({},'home',admin,id,true,'Comprobado')
  const path=`groups/home/cleaningRewards/${id}`
  const patch={memberId:'a',memberName:'Ana',label:'Limpiar el horno',amountCents:500,date:'2026-11-02',status:'revoked',hidden:true}
  await assert.rejects(correctCleaningReward({},'home',admin,id,{...patch,status:'approved'},'Eliminar'),/cancelar/)
  await assert.rejects(correctCleaningReward({},'home',actor,id,patch,'Eliminar'),/Solo el administrador/)
  await correctCleaningReward({},'home',admin,id,patch,'Registro de prueba eliminado')
  let saved={id,...documents.get(path)}
  const fine={...documents.get('groups/home/fines/fine'),id:'fine'}
  assert.equal(saved.adminCorrection.hidden,true)
  assert.equal(saved.appliedCents,0)
  assert.equal(fineNetAmount(attachCleaningRewards([fine],[saved])[0]),12)
  assert.equal(saved.originalRecord.amountCents,500)
  await submitExtraTask({},'home',actor,'oven','Nuevo trabajo distinto')
  await correctCleaningReward({},'home',admin,id,{...patch,hidden:false},'Recuperar registro')
  saved={id,...documents.get(path)}
  assert.equal(saved.adminCorrection.hidden,false)
  assert.equal(saved.status,'revoked')
  assert.equal(saved.adminHistory.length,2)
  assert.equal(fineNetAmount(attachCleaningRewards([fine],[saved])[0]),12)
  await correctCleaningReward({},'home',admin,id,{...patch,hidden:false,status:'approved'},'Restablecer descuento')
  assert.equal(fineNetAmount(attachCleaningRewards([fine],[{id,...documents.get(path)}])[0]),7)
})

test('admin siempre puede corregir y restablecer tras una duda, con original e historial conservados', async t => {
  const {documents}=fixture(t)
  documents.get('groups/home').createdBy='b'
  const actor={id:'a',name:'Ana'},admin={id:'b',name:'Bea'}
  await saveRewardSettings({},'home',admin,defaultRewardSettings())
  const id=await submitExtraTask({},'home',actor,'oven','Horno completo')
  await reviewExtraTask({},'home',admin,id,true,'Comprobado')
  await disputeExtraTask({},'home',actor,id,'Quedaban restos')
  await resolveExtraDispute({},'home',admin,`${id}_a`,true,'Aceptada la duda')
  await resolveExtraDispute({},'home',admin,`${id}_a`,false,'Corrijo mi decisión anterior')
  assert.equal(documents.get(`groups/home/cleaningRewardReviews/${id}_a`).reviewHistory.length,2)
  const patch={memberId:'a',memberName:'Ana',label:'Horno corregido',description:'Descripción corregida',note:'Comentario corregido',amountCents:300,status:'approved',date:'2026-11-02'}
  await assert.rejects(correctCleaningReward({},'home',actor,id,patch,'Intento'),/Solo el administrador/)
  await assert.rejects(correctCleaningReward({},'home',admin,id,{...patch,date:'2026-02-31'},'Error fecha'),/fecha válida/)
  await correctCleaningReward({},'home',admin,id,patch,'Restablecer tras comprobarlo de nuevo')
  const path=`groups/home/cleaningRewards/${id}`
  assert.equal(documents.get(path).originalRecord.status,'revoked')
  assert.equal(documents.get(path).originalRecord.amountCents,500)
  for (const status of ['pending','rejected','approved','revoked','approved']) {
    await correctCleaningReward({},'home',admin,id,{...patch,status},`Cambio a ${status}`)
  }
  const reward={id,...documents.get(path)}
  assert.equal(reward.adminHistory.length,6)
  assert.equal(reward.originalRecord.amountCents,500)
  assert.equal(fineNetAmount(attachCleaningRewards([{...documents.get('groups/home/fines/fine'),id:'fine'}],[reward])[0]),9)
  assert.equal(documents.get('groups/home/cleaningActivity/generated').type,'reward_corrected')
})

test('alta manual y edición mantienen el límite de deuda y no reutilizan sobrantes al retirar otra compensación', async t => {
  const {documents}=fixture(t)
  documents.get('groups/home').createdBy='b'
  const admin={id:'b',name:'Bea'}
  const patch={memberId:'a',memberName:'Ana',label:'Compensación manual',description:'Trabajo comprobado',note:'',amountCents:500,status:'approved',date:'2026-11-02'}
  const first=await correctCleaningReward({},'home',admin,null,patch,'Alta manual')
  const second=await correctCleaningReward({},'home',admin,null,{...patch,amountCents:1000},'Segundo trabajo')
  assert.equal(documents.get(`groups/home/cleaningRewards/${second}`).appliedCents,700)
  await correctCleaningReward({},'home',admin,first,{...patch,status:'revoked'},'Retirar primer trabajo')
  const rewards=[first,second].map(id=>({id,...documents.get(`groups/home/cleaningRewards/${id}`)}))
  assert.equal(fineNetAmount(attachCleaningRewards([{...documents.get('groups/home/fines/fine'),id:'fine'}],rewards)[0]),5)
})

test('extras: aprobación, repetición sin exclusividad, límite de deuda y duda aceptada restauran descuento', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy='b'
  const settings=defaultRewardSettings()
  await saveRewardSettings({},'home',{id:'b',name:'Bea'},settings)
  const actor={id:'a',name:'Ana'}, admin={id:'b',name:'Bea'}
  await submitExtraTask({},'home',actor,'oven','Horno completo y bandejas hoy')
  await assert.rejects(submitExtraTask({},'home',actor,'oven','Mismo trabajo'),/pendiente/)
  await assert.rejects(reviewExtraTask({},'home',actor,'reward-1',true,'Me apruebo'),/Solo el administrador/)
  await reviewExtraTask({},'home',admin,'reward-1',true,'Comprobado')
  await assert.rejects(reviewExtraTask({},'home',admin,'reward-1',true,'Duplicar'),/ya no está/)
  await submitExtraTask({},'home',actor,'oven','Otra limpieza nueva')
  await reviewExtraTask({},'home',admin,'reward-2',true,'Comprobada la nueva realización')
  await submitExtraTask({},'home',actor,'dishwasher','Lavavajillas limpio')
  await reviewExtraTask({},'home',admin,'reward-3',true,'Comprobado')
  assert.equal(documents.get('groups/home/cleaningRewards/reward-3').appliedCents,200)
  const rewards=()=>[...documents].filter(([key])=>key.startsWith('groups/home/cleaningRewards/')).map(([key,data])=>({...data,id:key.split('/').at(-1)}))
  const net=()=>fineNetAmount(attachCleaningRewards([{...documents.get('groups/home/fines/fine'),id:'fine'}],rewards())[0])
  assert.equal(net(),0)
  await assert.rejects(submitExtraTask({},'home',actor,'fridge','Sin deuda'),/No tienes multas/)
  await disputeExtraTask({},'home',actor,'reward-1','Quedaban restos en la bandeja')
  assert.equal(net(),0) // pending doubt does not remove a discount
  await resolveExtraDispute({},'home',admin,'reward-1_a',true,'He comprobado que no se hizo completo')
  assert.equal(net(),5)
  await adjustCleaningFine({},'home','fine',admin,'1','Ajuste adicional')
  assert.equal(net(),1)
  assert.equal(documents.get('groups/home/fines/fine').amount,12)
})

test('rachas se registran una sola vez, no gastan deuda futura y se invalidan al corregir la tarea', async t => {
  const { documents }=fixture(t)
  documents.get('groups/home').createdBy='b'
  documents.get('groups/home').cleaningSettings={mode:'manual',activeDays:[],zones:[],startDate:'2026-11-02'}
  documents.set('groups/home/cleaningRewardSettings/main',{...defaultRewardSettings(),streak:{enabled:true,weeks:1,amountCents:500,startsOn:'2026-11-02',version:'test'}})
  documents.set('groups/home/cleaningTasks/2026-11-03_oven',{date:'2026-11-03',slotId:'oven',assignedTo:'a',status:'done',doneAt:new Date(now)})
  const sync=()=>syncStreakRewards({},'home',[{id:'a',name:'Ana'}],'2026-11-09',{id:'b',name:'Bea'})
  await sync();await sync()
  const rewards=[...documents].filter(([key])=>key.startsWith('groups/home/cleaningRewards/')).map(([key,item])=>({...item,id:key.split('/').at(-1)}))
  assert.equal(rewards.length,1)
  assert.equal(rewards[0].appliedCents,500)
  const tasks=[...documents].filter(([key])=>key.startsWith('groups/home/cleaningTasks/')).map(([,item])=>item)
  const fine={...documents.get('groups/home/fines/fine'),id:'fine'}
  assert.equal(fineNetAmount(attachCleaningRewards([fine],rewards,tasks)[0]),7)
  tasks.find(task=>task.date==='2026-11-03').status='missed'
  assert.equal(fineNetAmount(attachCleaningRewards([fine],rewards,tasks)[0]),12)
})

test('una limpieza completada el día movido cuenta para la racha aunque se hayan guardado cambios meses después', async t => {
  const { documents } = fixture(t)
  const group = documents.get('groups/home')
  group.createdBy = 'b'
  group.cleaningSettings = {
    mode: 'auto', granularity: 'day', activeDays: [5], startDate: '2026-11-02',
    rotationOrder: ['a'], zones: [{ id: 'oven', label: 'Horno' }],
  }
  documents.set('groups/home/cleaningRewardSettings/main', {
    ...defaultRewardSettings(), streak: { enabled: true, weeks: 1, amountCents: 500, startsOn: '2026-11-02', version: 'moved' },
  })
  for (const [monday, baseDate, destination] of [
    ['2026-11-02', '2026-11-06', '2026-11-04'],
    ['2027-02-08', '2027-02-12', '2027-02-11'],
  ]) {
    const week = scheduleDay(monday)
    documents.set(`groups/home/cleaningSchedule/a_move_${week}`, {
      uid: 'a', kind: 'move', week, baseDay: scheduleDay(baseDate), day: scheduleDay(destination), moved: true,
    })
  }
  documents.set('groups/home/cleaningTasks/2026-11-04_oven', {
    date: '2026-11-04', slotId: 'oven', assignedTo: 'a', status: 'done', doneAt: new Date('2026-11-04T15:00:00Z'),
  })
  await syncStreakRewards({}, 'home', [{ id: 'a', name: 'Ana' }], '2027-02-15', { id: 'b', name: 'Bea' })
  const reward = documents.get('groups/home/cleaningRewards/streak_moved_a_2026-11-02_from_2026-11-04')
  assert.deepEqual(reward?.basis.map(task => task.taskKey), ['2026-11-04_oven'])
  assert.equal(reward.appliedCents, 500)
})

const reviewActor = { id: 'b', name: 'Bea' }
const reviewAdmin = { id: 'a', name: 'Ana' }
const reviewTaskKey = '2026-11-01_kitchen'
const reviewTaskPath = `groups/home/cleaningTasks/${reviewTaskKey}`
const reviewChecks = [{ id: 'floor', label: 'Suelo' }, { id: 'sink', label: 'Fregadero' }]

function reviewFixture(t) {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy = 'a'
  const task = documents.get(reviewTaskPath)
  task.status = 'done'
  task.doneBy = 'a'
  return documents
}

test('miembro plantea duda sin tocar tarea ni multa; admin acepta solo checks seleccionados', async t => {
  const documents = reviewFixture(t)
  const original = structuredClone(documents.get(reviewTaskPath))
  const reportId = await reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['floor'], 'Hay suciedad', reviewActor)
  assert.deepEqual(documents.get(reviewTaskPath), original)
  const reportPath = `groups/home/cleaningCheckReviews/${reportId}`
  assert.equal(documents.get(reportPath).status, 'pending')
  await assert.rejects(resolveCleaningCheckReview({}, 'home', reportId, reviewActor, true, 'Confirmado'), /Solo el administrador/)
  await assert.rejects(resolveCleaningCheckReview({}, 'home', reportId, reviewAdmin, true, ' '), /motivo/)
  await resolveCleaningCheckReview({}, 'home', reportId, reviewAdmin, true, 'Comprobado en persona')
  const saved = documents.get(reviewTaskPath)
  assert.equal(saved.checklist.floor.checked, false)
  assert.equal(saved.checklist.sink.checked, true)
  assert.equal(saved.checklistItems.length, 2)
  assert.equal(saved.checkDispute.reviewId, reportId)
  assert.equal(documents.get(reportPath).resolution.by, 'a')
  assert.equal(documents.get(reportPath).reason, 'Hay suciedad')
  assert.equal(documents.get('groups/home/fines/fine').amount, 12)
  await assert.rejects(resolveCleaningCheckReview({}, 'home', reportId, reviewAdmin, false, 'Cambiar decisión'), /ya está resuelta/)
})

test('descartar conserva tarea; valida motivos, miembros, duplicados y cambios de asignación', async t => {
  const documents = reviewFixture(t)
  await assert.rejects(reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['floor'], ' ', reviewActor), /motivo/)
  await assert.rejects(reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['floor'], 'Suciedad', {id:'outsider'}), /pertenecer/)
  const id = await reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['floor'], 'Suciedad', reviewActor)
  await assert.rejects(reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['floor'], 'Otra', reviewActor), /Ya has planteado/)
  const original = structuredClone(documents.get(reviewTaskPath))
  await resolveCleaningCheckReview({}, 'home', id, reviewAdmin, false, 'Se ha comprobado que sí está hecho')
  assert.deepEqual(documents.get(reviewTaskPath), original)
  const thirdId = await reportCleaningChecks({}, 'home', reviewTaskKey, 'a', reviewChecks, ['sink'], 'No está limpio', {id:'c',name:'Carlos'})
  documents.get(reviewTaskPath).doneAt = new Date(now + DAY_MS)
  await assert.rejects(resolveCleaningCheckReview({}, 'home', thirdId, reviewAdmin, true, 'Validar otra confirmación'), /ha cambiado/)
  delete documents.get(reviewTaskPath).doneAt
  documents.get(reviewTaskPath).assignedTo = 'b'
  await assert.rejects(resolveCleaningCheckReview({}, 'home', thirdId, reviewAdmin, true, 'Validar'), /ha cambiado/)
  assert.equal(documents.get(`groups/home/cleaningCheckReviews/${thirdId}`).status, 'pending')
  await resolveCleaningCheckReview({}, 'home', thirdId, reviewAdmin, false, 'La asignación ya cambió')
})

function fixture(t, finePending = false) {
  const fine = { id: 'fine', amount: 12, memberId: 'a', memberName: 'Ana', turnKey, date: '2026-11-01', status: 'active', createdAt: new Date(now),
    zoneLabel: 'Cocina', taskKey: '2026-11-01_kitchen', recoveryPolicy: { enabled: true, extraDays: 2, discountPercent: 50, minimumChecks: [{ id: 'floor', label: 'Barrer y fregar' }] } }
  const documents = new Map([
    ['groups/home', { memberIds: ['a', 'b', 'c'], cleaningSettings: { mode: 'manual', activeDays: [], startDate: '2026-11-01', zones: [] } }],
    ['groups/home/fines/fine', fine],
    ['groups/home/cleaningTasks/2026-11-01_kitchen', { date: '2026-11-01', slotId: 'kitchen', assignedTo: 'a', status: 'missed', finePending }],
  ])
  globalThis.recoveryFixture = {
    documents, clock: now,
    snapshot(path) { return { id: path.split('/').at(-1), ref: { path, id: path.split('/').at(-1) }, exists: () => documents.has(path), data: () => structuredClone(documents.get(path)) } },
  }
  t.after(() => { delete globalThis.recoveryFixture })
  return { documents, fine }
}

test('solicitud y aprobación tardía unánime mantienen la multa original y la tarea missed', async t => {
  const { documents, fine } = fixture(t)
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  assert.equal(documents.get(recoveryPath).status, 'pending')
  await assert.rejects(submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now), /Ya se ha solicitado/)
  await assert.rejects(reviewCleaningRecovery({}, 'home', turnKey, 'a', 'Ana', true), /No puedes votar/)
  globalThis.recoveryFixture.clock = now + 5 * DAY_MS
  assert.equal(await reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', true), 'pending')
  assert.equal(await reviewCleaningRecovery({}, 'home', turnKey, 'c', 'Carlos', true), 'approved')
  const saved = documents.get(recoveryPath)
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine], [{ id: turnKey, ...saved }])[0]), 6)
  assert.equal(documents.get('groups/home/fines/fine').amount, 12)
  assert.equal(documents.get('groups/home/cleaningTasks/2026-11-01_kitchen').status, 'missed')
  await assert.rejects(reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', true), /resuelta/)
})

test('una solicitud tardía o con mínimos incompletos no se persiste', async t => {
  const { documents } = fixture(t)
  await assert.rejects(submitCleaningRecovery({}, 'home', 'a', turnKey, [], now), /todos los mínimos/)
  await assert.rejects(submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now + 3 * DAY_MS), /terminado/)
  assert.equal(documents.has(recoveryPath), false)
})

test('no se pide recuperación mientras quedan multas por terminar de registrar', async t => {
  const { documents } = fixture(t, true)
  await assert.rejects(submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now), /terminen de resolverse/)
  assert.equal(documents.has(recoveryPath), false)
})

test('rechazo con motivo y exclusión de miembros que ya no pertenecen al grupo', async t => {
  const { documents } = fixture(t)
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  await assert.rejects(reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', false, ''), /Indica por qué/)
  documents.get('groups/home').memberIds = ['a', 'c']
  await assert.rejects(reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', true), /Ya no perteneces/)
  assert.equal(await reviewCleaningRecovery({}, 'home', turnKey, 'c', 'Carlos', false, 'No se ha fregado'), 'rejected')
  assert.equal(documents.get(recoveryPath).rejections.c, 'No se ha fregado')
})

test('sin revisión se aplica al declarar los mínimos y no cambia con los ajustes actuales', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home/fines/fine').recoveryPolicy.requiresReview = false
  documents.get('groups/home').memberIds = ['a']
  documents.get('groups/home').cleaningSettings.penalty = { recovery: { requiresReview: true } }
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  const saved = documents.get(recoveryPath)
  assert.equal(saved.status, 'approved')
  assert.deepEqual(saved.requiredVoterIds, [])
  const original = documents.get('groups/home/fines/fine')
  assert.equal(fineNetAmount(attachApprovedRecoveries([original], [saved])[0]), 6)
  assert.equal(original.amount, 12)
  await assert.rejects(reviewCleaningRecovery({}, 'home', turnKey, 'a', 'Ana', true), /resuelta/)
})

test('un usuario no puede convertir una recuperación antigua en automática', async t => {
  const { documents, fine } = fixture(t)
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  const forged = { ...documents.get(recoveryPath), requiresReview: false, requiredVoterIds: [], status: 'approved' }
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine], [forged])[0]), 12)
})

test('solo admin reduce, original y racha se conservan; anulación deja historial y no revive duplicados', async t => {
  const { documents } = fixture(t)
  const admin = { id: 'b', name: 'Bea' }
  documents.get('groups/home').createdBy = 'b'
  await assert.rejects(adjustCleaningFine({}, 'home', 'fine', { id: 'a', name: 'Ana' }, '5', 'Acuerdo'), /Solo el administrador/)
  await assert.rejects(adjustCleaningFine({}, 'home', 'fine', admin, '20', 'Acuerdo'), /menor que el actual/)
  await assert.rejects(adjustCleaningFine({}, 'home', 'fine', admin, '5.009', 'Acuerdo'), /dos decimales/)
  await assert.rejects(adjustCleaningFine({}, 'home', 'fine', admin, '5', '  '), /motivo/)
  await adjustCleaningFine({}, 'home', 'fine', admin, '5', 'Check registrado incorrectamente')
  const reduced = documents.get('groups/home/fines/fine')
  assert.equal(reduced.amount, 12)
  assert.equal(fineNetAmount(reduced), 5)
  assert.equal(reduced.adjustmentHistory.length, 1)
  assert.equal(documents.get('groups/home/cleaningTasks/2026-11-01_kitchen').status, 'missed')
  documents.set('groups/home/fines/duplicate', { ...reduced, id: 'duplicate' })
  await adjustCleaningFine({}, 'home', 'fine', admin, '0', 'Anulada por acuerdo del grupo')
  assert.equal(documents.get('groups/home/fines/fine').status, 'reversed')
  assert.equal(documents.get('groups/home/fines/duplicate').status, 'reversed')
  assert.equal(documents.get('groups/home/fines/fine').amount, 12)
  assert.equal(documents.get('groups/home/fines/fine').adjustmentHistory.length, 2)
})

test('recuperación y ajuste admin usan el menor importe, sin sumar descuentos dos veces', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy = 'b'
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  await reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', true)
  await reviewCleaningRecovery({}, 'home', turnKey, 'c', 'Carlos', true)
  await adjustCleaningFine({}, 'home', 'fine', { id: 'b', name: 'Bea' }, '4', 'Reducción adicional acordada')
  const fine = documents.get('groups/home/fines/fine')
  assert.equal(fine.amount, 12)
  assert.equal(fine.adminAdjustment.previousAmountCents, 600)
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine], [documents.get(recoveryPath)])[0]), 4)
})

test('admin valida su solicitud antigua pendiente sin inventar votos ni cambiar importe o racha', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy = 'a'
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  await reviewCleaningRecovery({}, 'home', turnKey, 'b', 'Bea', true)
  const before = structuredClone(documents.get(recoveryPath))
  globalThis.recoveryFixture.clock = now + 5 * DAY_MS
  await approveCleaningRecoveryAsAdmin({}, 'home', turnKey, { id:'a', name:'Ana' }, 'He comprobado que los mínimos están hechos')
  const saved = documents.get(recoveryPath)
  assert.equal(saved.status, 'approved')
  assert.deepEqual(saved.approvals, before.approvals)
  assert.deepEqual(saved.requiredVoterIds, before.requiredVoterIds)
  assert.deepEqual(saved.originalAmounts, before.originalAmounts)
  assert.equal(saved.adminResolution.by, 'a')
  const fine = documents.get('groups/home/fines/fine')
  const decorated = attachApprovedRecoveries([fine], [saved])[0]
  assert.equal(fineNetAmount(decorated), 6)
  assert.equal(decorated.approvedRecovery.adminResolution.by, 'a')
  assert.equal(fine.amount, 12)
  assert.equal(documents.get('groups/home/cleaningTasks/2026-11-01_kitchen').status, 'missed')
  documents.get('groups/home').createdBy = 'b'
  assert.equal(fineNetAmount(attachApprovedRecoveries([fine], [saved])[0]), 6)
  await assert.rejects(approveCleaningRecoveryAsAdmin({}, 'home', turnKey, {id:'b',name:'Bea'}, 'Otra validación'), /ya está resuelta/)
})

test('validar como admin exige permisos y motivo; no reabre una solicitud rechazada', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy = 'b'
  await submitCleaningRecovery({}, 'home', 'a', turnKey, ['fine:floor'], now)
  await assert.rejects(approveCleaningRecoveryAsAdmin({}, 'home', turnKey, {id:'a',name:'Ana'}, 'Motivo'), /Solo el administrador/)
  await assert.rejects(approveCleaningRecoveryAsAdmin({}, 'home', turnKey, {id:'b',name:'Bea'}, '  '), /motivo/)
  await reviewCleaningRecovery({}, 'home', turnKey, 'c', 'Carlos', false, 'No se hizo')
  await assert.rejects(approveCleaningRecoveryAsAdmin({}, 'home', turnKey, {id:'b',name:'Bea'}, 'Cambiar resolución'), /ya está resuelta/)
  assert.equal(documents.get(recoveryPath).status, 'rejected')
})

test('revisión de checks transaccional: solo admin, sin pisar asignaciones ni repetir la revisión', async t => {
  const { documents } = fixture(t)
  documents.get('groups/home').createdBy='b'
  const key='2026-11-01_kitchen'
  const task=documents.get('groups/home/cleaningTasks/'+key)
  task.status='done'; task.checklistItems=[{id:'floor',label:'Suelo'},{id:'sink',label:'Fregadero'}]
  await assert.rejects(disputeCleaningChecks({},'home',key,'a',[],['floor'],'Suelo sucio',{id:'a',name:'Ana'}),/Solo el administrador/)
  await assert.rejects(disputeCleaningChecks({},'home',key,'c',[],['floor'],'Suelo sucio',{id:'b',name:'Bea'}),/asignación/)
  await disputeCleaningChecks({},'home',key,'a',[],['floor'],'Suelo sucio',{id:'b',name:'Bea'})
  const saved=documents.get('groups/home/cleaningTasks/'+key)
  assert.equal(saved.status,'pending')
  assert.equal(saved.checklist.floor.checked,false)
  assert.equal(saved.checklist.sink.checked,true)
  assert.equal(saved.checkDispute.by,'b')
  assert.equal(documents.get('groups/home/cleaningActivity/generated').checkLabels[0],'Suelo')
  await assert.rejects(disputeCleaningChecks({},'home',key,'a',[],['sink'],'Otro paso',{id:'b',name:'Bea'}),/ya no/)
})

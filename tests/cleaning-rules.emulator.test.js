import assert from 'node:assert/strict'
import test from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, deleteDoc, getDoc, collection, getDocs, query, where, serverTimestamp, Timestamp, terminate } from 'firebase/firestore'
import { scheduleDay } from '../src/utils/cleaningSchedule.js'
import { adjustCleaningFine } from '../src/utils/cleaningFineAdjustments.js'
import { submitCleaningRecovery, reviewCleaningRecovery, approveCleaningRecoveryAsAdmin } from '../src/utils/cleaningRecoveryActions.js'
import { attachApprovedRecoveries } from '../src/utils/cleaningRecovery.js'
import { fineNetAmount } from '../src/utils/cleaningFines.js'
import { disputeCleaningChecks, reportCleaningChecks, resolveCleaningCheckReview } from '../src/utils/cleaningCheckDisputes.js'
import { saveRewardSettings, submitExtraTask, reviewExtraTask, disputeExtraTask, resolveExtraDispute, syncStreakRewards, correctCleaningReward } from '../src/utils/cleaningRewardActions.js'
import { defaultRewardSettings, attachCleaningRewards } from '../src/utils/cleaningRewards.js'
import { deleteFinePermanently, deleteRewardPermanently, editFineAmount, editRewardAmount } from '../src/utils/cleaningRecordAdmin.js'

// Opt-in: use only the disposable local demo emulator, never production.
test('reglas reales: ajustes solo admin, historial inmutable, aprobación opcional congelada y sin autovotos', {
  skip: process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8185',
}, async () => {
  const projectId = 'demo-cuentas-mobile'
  const apps = ['a', 'b', 'c'].map(uid => initializeApp({ projectId, apiKey: 'demo-key' }, `rules-${uid}-${Date.now()}`))
  const databases = apps.map((app, index) => {
    const db = getFirestore(app)
    connectFirestoreEmulator(db, '127.0.0.1', 8185, { mockUserToken: { sub: ['a','b','c'][index] } })
    return db
  })
  const [admin, member, third] = databases
  const groupId = `rules-${Date.now()}`
  const ref = (db, ...parts) => doc(db, 'groups', groupId, ...parts)
  const denied = promise => assert.rejects(promise, error => error.code === 'permission-denied')
  const date = '2026-11-29'
  const now = Date.now()
  function fine(id, requiresReview) {
    return { memberId:'a', memberName:'Ana', amount:12, status:'active', date, taskKey:`${date}_${id}`, turnKey:`${date}_a`, zoneLabel:'Cocina', createdAt:Timestamp.fromMillis(now),
      recoveryPolicy:{enabled:true,extraDays:2,discountPercent:50,requiresReview,minimumChecks:[{id:'floor',label:'Barrer y fregar'}]} }
  }
  try {
    await setDoc(ref(admin), { createdBy:'a', memberIds:['a','b','c'], cleaningSettings:{mode:'manual',activeDays:[],zones:[],startDate:date} })
    const asDay = scheduleDay(new Date(now).toISOString().slice(0, 10))
    const nextWeek = asDay + 7 - (asDay - 4) % 7
    const scheduleRef = (db, kind, week) => ref(db, 'cleaningSchedule', `b_${kind}_${week}`)
    const move = week => ({
      uid: 'b', kind: 'move', week, baseDay: week + 4, day: week + 2, moved: true, updatedAt: serverTimestamp(),
    })
    await setDoc(scheduleRef(member, 'move', nextWeek), move(nextWeek))
    await setDoc(scheduleRef(member, 'move', nextWeek + 70), move(nextWeek + 70))
    assert.equal((await getDoc(scheduleRef(admin, 'move', nextWeek))).data().day, nextWeek + 2)
    await denied(setDoc(scheduleRef(admin, 'move', nextWeek), move(nextWeek)))
    await denied(deleteDoc(scheduleRef(member, 'move', nextWeek)))
    await denied(setDoc(scheduleRef(member, 'move', nextWeek - 14), move(nextWeek - 14)))
    const preferred = week => ({ uid: 'b', kind: 'preferred', week, day: 3, updatedAt: serverTimestamp() })
    await setDoc(scheduleRef(member, 'preferred', nextWeek), preferred(nextWeek))
    await denied(setDoc(scheduleRef(member, 'preferred', nextWeek - 7), preferred(nextWeek - 7)))
    await denied(updateDoc(ref(member), { createdBy:'b' }))
    await denied(updateDoc(ref(member), { cleaningSettings:{penalty:{recovery:{requiresReview:false}}} }))
    await setDoc(ref(admin,'fines','fine'), fine('fine', true))
    await denied(updateDoc(ref(member,'fines','fine'), { adminAdjustment:{amountCents:0},adjustmentHistory:[] }))
    await denied(updateDoc(ref(admin,'fines','fine'), { amount:1 }))
    await adjustCleaningFine(admin, groupId, 'fine', {id:'a',name:'Ana'}, '8', 'Ajuste acordado por el grupo')
    let saved = (await getDoc(ref(admin,'fines','fine'))).data()
    assert.equal(saved.amount, 12)
    assert.equal(saved.adminAdjustment.amountCents, 800)
    assert.equal(saved.adjustmentHistory.length, 1)
    await denied(updateDoc(ref(member,'fines','fine'), { adjustmentHistory:[] }))
    await denied(updateDoc(ref(admin,'fines','fine'), { adjustmentHistory:[] }))
    await submitCleaningRecovery(admin, groupId, 'a', `${date}_a`, ['fine:floor'], now)
    await denied(updateDoc(ref(admin,'cleaningRecoveries',`${date}_a`), { status:'approved',approvals:{a:'Ana'},updatedAt:serverTimestamp() }))
    assert.equal(await reviewCleaningRecovery(member, groupId, `${date}_a`, 'b', 'Bea', true), 'pending')
    assert.equal(await reviewCleaningRecovery(third, groupId, `${date}_a`, 'c', 'Carlos', true), 'approved')
    await adjustCleaningFine(admin, groupId, 'fine', {id:'a',name:'Ana'}, '4', 'Reducción adicional justificada')
    saved = (await getDoc(ref(admin,'fines','fine'))).data()
    assert.equal(saved.adminAdjustment.previousAmountCents, 600)
    await adjustCleaningFine(admin, groupId, 'fine', {id:'a',name:'Ana'}, '0', 'Anulada por error de registro')
    assert.equal((await getDoc(ref(admin,'fines','fine'))).data().status, 'reversed')
    await denied(updateDoc(ref(member,'fines','fine'), { status:'active' }))

    const autoDate = '2026-11-28'
    const automatic = { ...fine('auto', false), date:autoDate, turnKey:`${autoDate}_a`,taskKey:`${autoDate}_auto` }
    await setDoc(ref(admin,'fines','auto'), automatic)
    await submitCleaningRecovery(admin, groupId, 'a', automatic.turnKey, ['auto:floor'], now)
    const auto = (await getDoc(ref(admin,'cleaningRecoveries',automatic.turnKey))).data()
    assert.equal(auto.status, 'approved')
    assert.deepEqual(auto.requiredVoterIds, [])

    const oldDate = '2026-11-27'
    await setDoc(ref(admin,'fines','old'), { ...fine('old', true),date:oldDate,turnKey:`${oldDate}_a` })
    await denied(setDoc(ref(admin,'cleaningRecoveries',`${oldDate}_a`), {...auto,date:oldDate,turnKey:`${oldDate}_a`,fineIds:['old'],originalAmounts:{old:1200},discounts:{old:600},submittedAt:serverTimestamp(),resolvedAt:serverTimestamp()}))

    const adminDate = '2026-11-26'
    const adminFine = { ...fine('admin-case', true), date:adminDate,turnKey:`${adminDate}_a`,taskKey:`${adminDate}_admin-case` }
    await setDoc(ref(admin,'fines','admin-case'), adminFine)
    await submitCleaningRecovery(admin, groupId, 'a', adminFine.turnKey, ['admin-case:floor'], now)
    const pending = (await getDoc(ref(admin,'cleaningRecoveries',adminFine.turnKey))).data()
    await denied(updateDoc(ref(member,'cleaningRecoveries',adminFine.turnKey), {
      status:'approved',updatedAt:serverTimestamp(),resolvedAt:serverTimestamp(),
      adminResolution:{by:'b',byName:'Bea',reason:'Intento de validar sin ser admin',at:serverTimestamp()},
    }))
    await approveCleaningRecoveryAsAdmin(admin, groupId, adminFine.turnKey, {id:'a',name:'Ana'}, 'Mínimos comprobados por el administrador')
    const validated = (await getDoc(ref(admin,'cleaningRecoveries',adminFine.turnKey))).data()
    assert.equal(validated.status, 'approved')
    assert.equal(validated.adminResolution.by, 'a')
    assert.deepEqual(validated.requiredVoterIds, pending.requiredVoterIds)
    assert.deepEqual(validated.approvals, {})
    assert.equal(fineNetAmount(attachApprovedRecoveries([{...adminFine,id:'admin-case'}], [validated])[0]), 6)
    assert.equal((await getDoc(ref(admin,'fines','admin-case'))).data().amount, 12)
    await denied(updateDoc(ref(admin,'cleaningRecoveries',adminFine.turnKey), {'adminResolution.reason':'Cambiar el motivo después'}))

    const taskKey='2026-10-01_kitchen'
    await setDoc(ref(admin,'cleaningTasks',taskKey),{date:'2026-10-01',slotId:'kitchen',zoneLabel:'Cocina',assignedTo:'b',status:'done',doneBy:'b',
      checklistItems:[{id:'floor',label:'Suelo'},{id:'sink',label:'Fregadero'}]})
    await denied(updateDoc(ref(member,'cleaningTasks',taskKey),{checkDispute:{by:'b'}}))
    await disputeCleaningChecks(admin,groupId,taskKey,'b',[],['floor'],'El suelo no está fregado',{id:'a',name:'Ana'})
    const disputed=(await getDoc(ref(admin,'cleaningTasks',taskKey))).data()
    assert.equal(disputed.checklist.sink.checked,true)
    assert.equal(disputed.checklist.floor.checked,false)
    assert.equal('doneBy' in disputed,false)
    await denied(updateDoc(ref(member,'cleaningTasks',taskKey),{'checkDispute.reason':'Borrar motivo'}))

    const reportTaskKey = '2026-11-19_kitchen'
    const checks = [{id:'floor',label:'Suelo'},{id:'sink',label:'Fregadero'}]
    await setDoc(ref(admin,'cleaningTasks',reportTaskKey), {date:'2026-11-19',slotId:'kitchen',assignedTo:'a',status:'done',doneBy:'a'})
    const reportId = await reportCleaningChecks(member, groupId, reportTaskKey, 'a', checks, ['floor'], 'Suelo sucio', {id:'b',name:'Bea'})
    const reportRef = ref(member,'cleaningCheckReviews',reportId)
    const report = (await getDoc(reportRef)).data()
    assert.equal((await getDoc(ref(admin,'cleaningTasks',reportTaskKey))).data().status, 'done')
    await denied(setDoc(ref(member,'cleaningCheckReviews',`${reportTaskKey}_c`), {...report,reportedBy:'c',createdAt:serverTimestamp()}))
    await denied(updateDoc(reportRef, {reason:'Cambiar denuncia'}))
    await denied(updateDoc(reportRef, {status:'accepted',resolution:{by:'b',byName:'Bea',reason:'Aprobarme',at:serverTimestamp()}}))
    await resolveCleaningCheckReview(admin, groupId, reportId, {id:'a',name:'Ana'}, true, 'Comprobado')
    const reviewed = (await getDoc(ref(admin,'cleaningTasks',reportTaskKey))).data()
    assert.equal(reviewed.checklist.floor.checked, false)
    assert.equal(reviewed.checklist.sink.checked, true)
    assert.equal((await getDoc(reportRef)).data().status, 'accepted')
    await denied(updateDoc(ref(admin,'cleaningCheckReviews',reportId), {'resolution.reason':'Reescribir historial'}))

    const rejectKey = '2026-11-18_kitchen'
    await setDoc(ref(admin,'cleaningTasks',rejectKey), {date:'2026-11-18',slotId:'kitchen',assignedTo:'a',status:'done',checklistItems:checks})
    const rejectId = await reportCleaningChecks(third, groupId, rejectKey, 'a', checks, ['sink'], 'Hay restos', {id:'c',name:'Carlos'})
    await resolveCleaningCheckReview(admin, groupId, rejectId, {id:'a',name:'Ana'}, false, 'Ya estaba limpio')
    assert.equal((await getDoc(ref(admin,'cleaningTasks',rejectKey))).data().status, 'done')
    assert.equal((await getDoc(ref(admin,'cleaningCheckReviews',rejectId))).data().status, 'rejected')
    await saveRewardSettings(admin,groupId,{id:'a',name:'Ana'},defaultRewardSettings())
    await denied(setDoc(ref(member,'cleaningRewardSettings','main'),defaultRewardSettings()))
    await setDoc(ref(admin,'fines','reward-fine'),{memberId:'b',memberName:'Bea',amount:12,status:'active',taskKey:'reward-task',date:'2026-10-01',createdAt:serverTimestamp()})
    const extraId=await submitExtraTask(member,groupId,{id:'b',name:'Bea'},'oven','Horno y bandejas completos hoy')
    const extraRef=ref(member,'cleaningRewards',extraId)
    const extra=(await getDoc(extraRef)).data()
    await denied(updateDoc(extraRef,{status:'approved',allocations:{'reward-fine':500},appliedCents:500,resolution:{by:'b',byName:'Bea',reason:'Me apruebo',at:serverTimestamp()}}))
    await denied(updateDoc(extraRef,{amountCents:999999}))
    await reviewExtraTask(admin,groupId,{id:'a',name:'Ana'},extraId,true,'Horno comprobado')
    let reward={id:extraId,...(await getDoc(extraRef)).data()}
    assert.equal(reward.amountCents,extra.amountCents)
    assert.equal(fineNetAmount(attachCleaningRewards([{id:'reward-fine',memberId:'b',amount:12,status:'active'}],[reward])[0]),7)
    await denied(updateDoc(extraRef,{status:'revoked',revocation:{by:'b',byName:'Bea',reason:'Cambiar historial',at:serverTimestamp()}}))
    await disputeExtraTask(third,groupId,{id:'c',name:'Carlos'},extraId,'Quedaba grasa')
    await resolveExtraDispute(admin,groupId,{id:'a',name:'Ana'},`${extraId}_c`,true,'He comprobado que faltaban bandejas')
    reward={id:extraId,...(await getDoc(extraRef)).data()}
    assert.equal(fineNetAmount(attachCleaningRewards([{id:'reward-fine',memberId:'b',amount:12,status:'active'}],[reward])[0]),12)
    await denied(updateDoc(ref(admin,'cleaningRewardReviews',`${extraId}_c`),{'resolution.reason':'Reescribir'}))
    const serviceApp=initializeApp({projectId,apiKey:'demo-key'},`service-${Date.now()}`)
    apps.push(serviceApp)
    const serviceDb=getFirestore(serviceApp)
    databases.push(serviceDb)
    connectFirestoreEmulator(serviceDb,'127.0.0.1',8185,{mockUserToken:{sub:'v7xXR2bXCfTvEZyTabvIM4WrgPn1'}})
    await updateDoc(ref(admin),{cleaningSettings:{mode:'manual',activeDays:[],zones:[],startDate:'2026-11-02'}})
    await setDoc(ref(admin,'cleaningRewardSettings','main'),{...defaultRewardSettings(),streak:{enabled:true,weeks:1,amountCents:500,startsOn:'2026-11-02',version:'service-test'}})
    await setDoc(ref(admin,'cleaningTasks','2026-11-03_oven'),{date:'2026-11-03',slotId:'oven',assignedTo:'b',status:'done',doneAt:serverTimestamp()})
    await syncStreakRewards(serviceDb,groupId,[{id:'b',name:'Bea'}],'2026-11-09',{id:'system',name:'Sistema'},true)
    assert.equal((await getDoc(ref(admin,'cleaningRewards','streak_service-test_b_2026-11-02_from_2026-11-03'))).data().status,'approved')
    const correction={memberId:'b',memberName:'Bea',label:'Horno corregido',description:'Revisión posterior',note:'Trabajo realizado',amountCents:300,status:'approved',date:'2026-11-03'}
    await assert.rejects(correctCleaningReward(member,groupId,{id:'b',name:'Bea'},extraId,correction,'Autocorrección'),/Solo el administrador/)
    await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},extraId,correction,'Restablecer tras una duda resuelta')
    let edited=(await getDoc(extraRef)).data()
    assert.equal(edited.adminHistory.length,1)
    assert.equal(edited.originalRecord.status,'revoked')
    await denied(updateDoc(extraRef,{adminHistory:[]}))
    await denied(updateDoc(ref(admin,'cleaningRewards',extraId),{'originalRecord.amountCents':1}))
    await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},extraId,{...correction,status:'revoked'},'Retirar de nuevo')
    await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},extraId,{...correction,amountCents:200},'Volver a aprobar con importe corregido')
    edited=(await getDoc(extraRef)).data()
    assert.equal(edited.adminHistory.length,3)
    await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},extraId,{...correction,status:'revoked',hidden:true},'Eliminar realización de prueba')
    edited=(await getDoc(extraRef)).data()
    assert.equal(edited.adminCorrection.hidden,true)
    assert.equal(edited.appliedCents,0)
    assert.deepEqual(edited.allocations,{})
    await denied(updateDoc(extraRef,{'adminCorrection.hidden':false}))
    await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},extraId,{...correction,status:'revoked',hidden:false},'Recuperar registro sin descuento')
    edited=(await getDoc(extraRef)).data()
    assert.equal(edited.adminCorrection.hidden,false)
    assert.equal(edited.status,'revoked')
    assert.equal(edited.adminHistory.length,5)
    await resolveExtraDispute(admin,groupId,{id:'a',name:'Ana'},`${extraId}_c`,false,'Cambiar resolución anterior conservando historial')
    assert.equal((await getDoc(ref(admin,'cleaningRewardReviews',`${extraId}_c`))).data().reviewHistory.length,2)
    const manualId=await correctCleaningReward(admin,groupId,{id:'a',name:'Ana'},null,correction,'Compensación añadida por el administrador')
    assert.equal((await getDoc(ref(admin,'cleaningRewards',manualId))).data().kind,'manual')
    await updateDoc(ref(admin,'cleaningTasks','2026-11-03_oven'),{status:'missed'})
    await syncStreakRewards(serviceDb,groupId,[{id:'b',name:'Bea'}],'2026-11-09',{id:'system',name:'Sistema'},true)
    assert.equal((await getDoc(ref(admin,'cleaningRewards','streak_service-test_b_2026-11-02_from_2026-11-03'))).data().status,'revoked')

    const adminActor = { id: 'a', name: 'Ana' }
    const activityFor = async key => getDocs(query(collection(admin, 'groups', groupId, 'cleaningActivity'), where('taskKey', '==', key)))
    const fineRef = ref(admin, 'fines', 'reward-fine')
    const activeReward = ref(admin, 'cleaningRewards', manualId)
    await adjustCleaningFine(admin, groupId, 'reward-fine', adminActor, '6', 'Ajuste anterior')
    const originalFine = (await getDoc(fineRef)).data()
    await denied(updateDoc(ref(member, 'fines', 'reward-fine'), { reviewedAmountCents: 2 }))
    await denied(deleteDoc(ref(member, 'fines', 'reward-fine')))
    await editFineAmount(admin, groupId, adminActor, 'reward-fine', '14')
    assert.deepEqual((await getDoc(fineRef)).data(), { ...originalFine, reviewedAmountCents: 1400 + (await getDoc(activeReward)).data().appliedCents })
    await adjustCleaningFine(admin, groupId, 'reward-fine', adminActor, '13', 'Reducción ordinaria posterior')
    assert.equal((await getDoc(fineRef)).data().adjustmentHistory.length, 2)

    const originalReward = (await getDoc(activeReward)).data()
    const eventCount = (await activityFor(manualId)).size
    await denied(updateDoc(ref(member, 'cleaningRewards', manualId), { amountCents: 2 }))
    await denied(deleteDoc(ref(member, 'cleaningRewards', manualId)))
    await editRewardAmount(admin, groupId, adminActor, manualId, '4')
    const changedReward = (await getDoc(activeReward)).data()
    assert.equal(changedReward.amountCents, 400)
    assert.equal(changedReward.appliedCents, 400)
    assert.deepEqual(changedReward.adminHistory, originalReward.adminHistory)
    assert.deepEqual(changedReward.originalRecord, originalReward.originalRecord)
    assert.equal((await activityFor(manualId)).size, eventCount)

    const taskRef = ref(admin, 'cleaningTasks', 'reward-task')
    await setDoc(taskRef, { assignedTo: 'b', status: 'missed', finePending: true, fineId: 'reward-fine' })
    await deleteFinePermanently(admin, groupId, adminActor, 'reward-fine')
    assert.equal((await getDoc(fineRef)).exists(), false)
    assert.equal((await getDoc(taskRef)).data().finePending, false)
    assert.equal('fineId' in (await getDoc(taskRef)).data(), false)
    assert.equal((await getDoc(activeReward)).data().appliedCents, 0)
    await deleteRewardPermanently(admin, groupId, adminActor, extraId)
    assert.equal((await getDoc(extraRef)).exists(), false)
    assert.equal((await getDoc(ref(admin, 'cleaningRewardReviews', `${extraId}_c`))).exists(), false)
    assert.equal((await activityFor(extraId)).size, 0)
    const streakId = 'streak_service-test_b_2026-11-02_from_2026-11-03'
    await deleteRewardPermanently(admin, groupId, adminActor, streakId)
    await setDoc(ref(admin,'cleaningTasks','2026-11-03_oven'),{date:'2026-11-03',slotId:'oven',assignedTo:'b',status:'done',doneAt:serverTimestamp()})
    await syncStreakRewards(serviceDb,groupId,[{id:'b',name:'Bea'}],'2026-11-09',{id:'system',name:'Sistema'},true)
    assert.equal((await getDoc(ref(admin, 'cleaningRewards', streakId))).exists(), false)
    assert.equal((await activityFor(streakId)).size, 0)

    // At 50%, two one-cent fines get a total discount of one cent.
    // Permanently deleting one fine must not recalculate the other's approved discount.
    const sharedDate = '2026-10-28', sharedTurn = `${sharedDate}_a`
    for (const id of ['shared-a', 'shared-b']) {
      await setDoc(ref(admin, 'fines', id), {
        ...fine(id, false), amount: 0.01, date: sharedDate, turnKey: sharedTurn, taskKey: `${sharedDate}_${id}`,
      })
    }
    await submitCleaningRecovery(admin, groupId, 'a', sharedTurn, ['shared-a:floor', 'shared-b:floor'], now)
    const sharedRecovery = ref(admin, 'cleaningRecoveries', sharedTurn)
    const before = (await getDoc(sharedRecovery)).data()
    assert.equal(before.discounts['shared-b'], 0)
    await deleteFinePermanently(admin, groupId, adminActor, 'shared-a')
    const after = (await getDoc(sharedRecovery)).data()
    assert.deepEqual(after.fineIds, ['shared-b'])
    assert.deepEqual(after.originalAmounts, { 'shared-b': 1 })
    assert.deepEqual(after.discounts, { 'shared-b': 0 })
    const survivor = { ...(await getDoc(ref(admin, 'fines', 'shared-b'))).data(), id: 'shared-b' }
    assert.equal(fineNetAmount(attachApprovedRecoveries([survivor], [after])[0]), 0.01)
    await deleteFinePermanently(admin, groupId, adminActor, 'shared-b')
    assert.equal((await getDoc(sharedRecovery)).exists(), false)
  } finally {
    await Promise.all(databases.map(terminate))
    await Promise.all(apps.map(deleteApp))
  }
})

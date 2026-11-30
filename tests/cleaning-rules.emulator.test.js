import assert from 'node:assert/strict'
import test from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc, serverTimestamp, Timestamp, terminate } from 'firebase/firestore'
import { adjustCleaningFine } from '../src/utils/cleaningFineAdjustments.js'
import { submitCleaningRecovery, reviewCleaningRecovery } from '../src/utils/cleaningRecoveryActions.js'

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
  } finally {
    await Promise.all(databases.map(terminate))
    await Promise.all(apps.map(deleteApp))
  }
})

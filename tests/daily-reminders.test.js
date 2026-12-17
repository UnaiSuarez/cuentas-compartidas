import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { calculateBalances } from '../src/utils/calculateSettlement.js'
import { activeUniqueFines } from '../src/utils/cleaningFines.js'

// Ejecuta el handler real con Firebase en memoria y el envío interceptado.
// Ninguna prueba utiliza credenciales, red ni datos reales.
const mockModules = {
  'firebase/app': 'export const getApps = () => [{}]; export const initializeApp = () => ({});',
  'firebase/auth': `
    export const getAuth = () => ({});
    export const signInWithEmailAndPassword = async () => ({ user: { getIdToken: async () => 'test-token' } });
  `,
  'firebase/firestore': `
    export const getFirestore = () => ({});
    export const doc = (_, ...parts) => ({ path: parts.join('/'), id: parts.at(-1) });
    export const collection = doc;
    export const query = ref => ref;
    export const where = () => null;
    export const serverTimestamp = () => new Date();
    export const Timestamp = { fromDate: date => date };
    export const getDoc = async ref => globalThis.__cronTest.snapshot(ref.path);
    export const getDocs = async ref => globalThis.__cronTest.collection(ref.path);
    export const setDoc = async (ref, data) => globalThis.__cronTest.documents.set(ref.path, data);
    export const updateDoc = async (ref, data) => Object.assign(globalThis.__cronTest.documents.get(ref.path), data);
    export const addDoc = async () => ({});
    export const runTransaction = async (_, callback) => callback({
      get: getDoc,
      set: (ref, data) => {
        if (ref.path.includes('/fines/') && globalThis.__cronTest.failFineWrites > 0) {
          globalThis.__cronTest.failFineWrites--;
          throw new Error('temporary fine write failure');
        }
        globalThis.__cronTest.documents.set(ref.path, {
          ...globalThis.__cronTest.documents.get(ref.path), ...data,
        });
      },
      update: updateDoc,
    });
  `,
}
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (mockModules[specifier]) {
      return { url: `data:text/javascript,${encodeURIComponent(mockModules[specifier])}`, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { default: handler } = await import('../api/daily-reminders.js')
hooks.deregister()

async function runCron(t, { transactions = [], fines = [], tasks = [], recoveries = [], cleaningSettings, rewardSettings, failFineWrites = 0 } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-02T12:00:00Z') })
  const member = { id: 'alice', name: 'Alice', telegramChatId: 123 }
  const documents = new Map([
    ['users/alice', member],
    ...(rewardSettings ? [['groups/home/cleaningRewardSettings/main', rewardSettings]] : []),
    ['groups/home', { memberIds: ['alice'], cleaningSettings }],
    ...transactions.map((tx, i) => [`groups/home/transactions/${i}`, tx]),
    ...fines.map((fine, i) => [`groups/home/fines/${i}`, fine]),
    ...tasks.map(task => [`groups/home/cleaningTasks/${task.date}_${task.slotId}`, task]),
    ...recoveries.map(recovery => [`groups/home/cleaningRecoveries/${recovery.id}`, recovery]),
  ])
  const snapshot = ref => ({
    id: ref.split('/').at(-1), ref: { path: ref, id: ref.split('/').at(-1) }, exists: () => documents.has(ref),
    data: () => structuredClone(documents.get(ref)),
  })
  globalThis.__cronTest = {
    documents, snapshot, failFineWrites,
    collection(ref) {
      const docs = [...documents.keys()]
        .filter(key => key.startsWith(`${ref}/`) && key.split('/').length === ref.split('/').length + 1)
        .map(snapshot)
      return { docs, size: docs.length, forEach: callback => docs.forEach(callback) }
    },
  }
  t.after(() => { delete globalThis.__cronTest })
  for (const key of ['CRON_SECRET', 'CRON_SERVICE_EMAIL', 'CRON_SERVICE_PASSWORD']) {
    const previous = process.env[key]
    process.env[key] = 'test-only'
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    sent.push(JSON.parse(options.body))
    return { ok: true }
  })
  let response
  const res = {
    status(code) { assert.equal(code, 200); return this },
    json(data) { response = data },
  }
  const invoke = async (expectFailure = false) => {
    await handler({ query: { secret: 'test-only' } }, res)
    if (expectFailure) assert.equal(response.errors[0]?.message, 'temporary fine write failure')
    else assert.deepEqual(response.errors, [])
  }
  await invoke(failFineWrites > 0)
  return { sent, documents, invoke, member }
}

test('cron registra racha una vez y usa compensaciones netas en avisos', async t => {
  const {documents,invoke,sent}=await runCron(t,{
    fines:[{id:'old',taskKey:'old',memberId:'alice',amount:60,status:'active',date:'2026-10-01'}],
    tasks:[{date:'2026-10-20',slotId:'kitchen',assignedTo:'alice',status:'done',doneAt:new Date('2026-10-20T12:00:00Z')}],
    cleaningSettings:{mode:'manual',activeDays:[],zones:[],startDate:'2026-10-19'},
    rewardSettings:{tasks:[],streak:{enabled:true,startsOn:'2026-10-19',version:'test',weeks:1,amountCents:500}},
  })
  assert.match(sent[0].body,/Debes 55€ al grupo/)
  await invoke()
  assert.equal([...documents.keys()].filter(key=>key.startsWith('groups/home/cleaningRewards/')).length,1)
})

test('el aviso usa el saldo de la interfaz, sin multas anuladas ni duplicadas', async t => {
  const transactions = [{ type: 'income', amount: 120, paidBy: 'alice' }]
  const fines = [
    { memberId: 'alice', amount: 10, taskKey: 'task-1', status: 'active' },
    { memberId: 'alice', amount: 10, taskKey: 'task-1', status: 'active' },
    { memberId: 'alice', amount: 15, taskKey: 'task-2', status: 'reversed' },
  ]
  const { sent, member } = await runCron(t, { transactions, fines })
  const balance = calculateBalances(transactions, [member], activeUniqueFines(fines)).alice
  assert.equal(balance, 110)
  assert.equal(sent.length, 1)
  assert.match(sent[0].body, /Tienes 110€ a favor/)
})

test('una multa anulada no provoca un aviso falso de deuda', async t => {
  const { sent } = await runCron(t, {
    fines: [{ memberId: 'alice', amount: 60, taskKey: 'task-1', status: 'reversed' }],
  })
  assert.deepEqual(sent, [])
})

test('el saldo incluye la multa creada en el mismo pase y no la duplica al repetir', async t => {
  const { sent, documents, invoke } = await runCron(t, {
    transactions: [{ type: 'expense', paymentMode: 'common', amount: 45, splitAmong: ['alice'] }],
    cleaningSettings: {
      mode: 'auto', activeDays: [7], startDate: '2026-11-01', graceDays: 0,
      zones: [{ id: 'kitchen', label: 'Cocina', checklist: [{ id: 'floor', label: 'Suelo' }] }],
      penalty: { enabled: false, fine: true, fineAmount: 10 },
    },
  })
  assert.equal(sent.length, 1)
  assert.match(sent[0].body, /Debes 55€ al grupo/)
  await invoke()
  assert.equal(sent.length, 2)
  assert.match(sent[1].body, /Debes 55€ al grupo/)
  assert.equal([...documents.keys()].filter(key => key.startsWith('groups/home/fines/')).length, 1)
})

test('cron: cobra solo checks pendientes y aplica una racha global a zonas distintas', async t => {
  const checklist = Array.from({ length: 10 }, (_, i) => ({ id: `check-${i}`, label: `Paso ${i}` }))
  const checked = Object.fromEntries(checklist.slice(0, 7).map(item => [item.id, { checked: true }]))
  const { documents, invoke } = await runCron(t, {
    cleaningSettings: {
      mode: 'auto', activeDays: [6, 7], startDate: '2026-10-31', graceDays: 0,
      zones: [{ id: 'kitchen', label: 'Cocina', checklist }, { id: 'bathroom', label: 'Baño', checklist }],
      penalty: { fine: true, enabled: false, fineAmount: 2, escalationMode: 'add', escalationValue: 1 },
    },
    tasks: [
      { date: '2026-10-31', slotId: 'kitchen', assignedTo: 'alice', status: 'missed' },
      { date: '2026-10-31', slotId: 'bathroom', assignedTo: 'alice', status: 'missed' },
      { date: '2026-11-01', slotId: 'kitchen', assignedTo: 'alice', status: 'pending', checklist: checked },
      { date: '2026-11-01', slotId: 'bathroom', assignedTo: 'alice', status: 'pending', checklist: checked },
    ],
    fines: [{ memberId: 'alice', amount: 6, date: '2026-10-31', taskKey: '2026-10-31_kitchen', status: 'active' }],
  })
  for (const zone of ['kitchen', 'bathroom']) {
    const fine = documents.get(`groups/home/fines/2026-11-01_${zone}`)
    assert.equal(fine.pendingCount, 3)
    assert.equal(fine.unitAmount, 3)
    assert.equal(fine.amount, 9)
    assert.equal(fine.offenseNumber, 2)
    assert.equal(documents.get(`groups/home/cleaningTasks/2026-11-01_${zone}`).fineId, `2026-11-01_${zone}`)
  }
  assert.equal(documents.get('groups/home/fines/0').amount, 6, 'la multa antigua conserva su importe')
  await invoke()
  assert.equal([...documents.keys()].filter(key => key.startsWith('groups/home/fines/')).length, 3)
})

test('cron: la multiplicación conserva la racha anterior a la ventana de 14 días', async t => {
  const { documents } = await runCron(t, {
    cleaningSettings: {
      mode: 'manual', activeDays: [7], startDate: '2026-10-01', graceDays: 0,
      zones: [{ id: 'kitchen', label: 'Cocina', checklist: [{ id: 'floor', label: 'Suelo' }] }],
      penalty: { fine: true, enabled: false, fineAmount: 2, escalationMode: 'multiply', escalationValue: 2 },
    },
    tasks: [
      { date: '2026-10-11', slotId: 'bathroom', assignedTo: 'alice', status: 'missed' },
      { date: '2026-11-01', slotId: 'kitchen', assignedTo: 'alice', status: 'pending' },
    ],
  })
  const fine = documents.get('groups/home/fines/2026-11-01_kitchen')
  assert.equal(fine.offenseNumber, 2)
  assert.equal(fine.amount, 4)
})

test('cron: un turno completo entre dos fallos reinicia el importe base', async t => {
  const { documents } = await runCron(t, {
    cleaningSettings: {
      mode: 'manual', activeDays: [7], startDate: '2026-10-01', graceDays: 0,
      zones: [{ id: 'kitchen', label: 'Cocina', checklist: [{ id: 'floor', label: 'Suelo' }] }],
      penalty: { fine: true, enabled: false, fineAmount: 2, escalationMode: 'multiply', escalationValue: 2 },
    },
    tasks: [
      { date: '2026-10-11', slotId: 'bathroom', assignedTo: 'alice', status: 'missed' },
      { date: '2026-10-18', slotId: 'kitchen', assignedTo: 'alice', status: 'done' },
      { date: '2026-11-01', slotId: 'kitchen', assignedTo: 'alice', status: 'pending' },
    ],
  })
  assert.equal(documents.get('groups/home/fines/2026-11-01_kitchen').amount, 2)
})

test('cron: recupera una multa tras un fallo de escritura sin perderla ni duplicarla', async t => {
  const { documents, invoke } = await runCron(t, {
    failFineWrites: 1,
    cleaningSettings: {
      mode: 'auto', activeDays: [7], startDate: '2026-11-01', graceDays: 0,
      zones: [{ id: 'kitchen', label: 'Cocina', checklist: [{ id: 'floor', label: 'Suelo' }] }],
      penalty: { fine: true, enabled: false, fineAmount: 2 },
    },
  })
  const key = 'groups/home/cleaningTasks/2026-11-01_kitchen'
  assert.equal(documents.get(key).finePending, true)
  assert.equal(documents.has('groups/home/fines/2026-11-01_kitchen'), false)
  await invoke()
  assert.equal(documents.get(key).finePending, false)
  assert.equal(documents.get('groups/home/fines/2026-11-01_kitchen').amount, 2)
  await invoke()
  assert.equal([...documents.keys()].filter(path => path.startsWith('groups/home/fines/')).length, 1)
})

test('cron: usa el importe neto tras aprobar una recuperación, igual que la interfaz', async t => {
  const fine = { memberId: 'alice', amount: 120, taskKey: '2026-11-01_kitchen', turnKey: '2026-11-01_alice', status: 'active', createdAt: new Date('2026-11-01T12:00:00Z'),
    recoveryPolicy: { enabled: true, extraDays: 2, discountPercent: 50, minimumChecks: [{ id: 'floor', label: 'Barrer y fregar' }] } }
  const recovery = { id: '2026-11-01_alice', turnKey: fine.turnKey, memberId: 'alice', status: 'approved', fineIds: ['0'], requiredVoterIds: ['bob'],
    approvals: { bob: 'Bob' }, rejections: {}, originalAmounts: { 0: 12000 }, discounts: { 0: 6000 }, discountPercent: 50, originalTotal: 120, discountTotal: 60,
    minimumChecks: [{ key: '0:floor' }], submittedAt: new Date('2026-11-02T10:00:00Z') }
  const { sent } = await runCron(t, { fines: [fine], recoveries: [recovery] })
  assert.equal(sent.length, 1)
  assert.match(sent[0].body, /Debes 60€ al grupo/)
})

test('cron: revisión antigua fuera de ventana multa solo el check cuestionado y reintenta', async t => {
  const {documents,invoke}=await runCron(t,{
    failFineWrites:1,
    cleaningSettings:{mode:'manual',activeDays:[],startDate:'2026-10-01',graceDays:0,zones:[],penalty:{fine:true,enabled:false,fineAmount:2}},
    tasks:[{date:'2026-10-01',slotId:'kitchen',zoneLabel:'Cocina',assignedTo:'alice',status:'pending',checkDispute:{by:'admin'},
      checklistItems:[{id:'floor',label:'Suelo'},{id:'sink',label:'Fregadero'}],checklist:{floor:{checked:false},sink:{checked:true}}}],
  })
  const taskKey='groups/home/cleaningTasks/2026-10-01_kitchen'
  assert.equal(documents.get(taskKey).finePending,true)
  await invoke()
  assert.equal(documents.get(taskKey).finePending,false)
  const fine=documents.get('groups/home/fines/2026-10-01_kitchen')
  assert.equal(fine.amount,2)
  assert.equal(fine.pendingCount,1)
  assert.deepEqual(fine.pendingChecks.map(item=>item.id),['floor'])
})

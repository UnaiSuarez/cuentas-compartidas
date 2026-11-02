import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const firestoreMock = `
  export const collection = (_, ...parts) => ({path: parts.join('/')});
  export const doc = (_, ...parts) => ({path: parts.join('/'), id: parts.at(-1)});
  export const where = (_, __, code) => code;
  export const query = (ref, code) => ({...ref, code});
  export const getDocs = async ref => globalThis.joinFixture.find(ref.code);
  export const getDoc = async ref => globalThis.joinFixture.read(ref);
  export const runTransaction = async (_, callback) => globalThis.joinFixture.transact(callback);
  export const arrayUnion = value => ({union: value});
  export const serverTimestamp = () => 'test-timestamp';
`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'firebase/firestore') return { url: `data:text/javascript,${encodeURIComponent(firestoreMock)}`, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})
const { joinGroupByCode } = await import('../src/utils/joinGroup.js')
hooks.deregister()

function fixture(t, { members = ['admin'], denyCommit = false, denyNotifications = false } = {}) {
  const documents = new Map([
    ['groups/home', { name: 'Test', code: 'ABC123', memberIds: members }],
    ['users/new', { name: 'Nuevo', groupIds: [] }],
    ['users/admin', { name: 'Admin', groupIds: ['home'] }],
  ])
  const snapshot = ref => ({ id: ref.id, ref, exists: () => documents.has(ref.path), data: () => structuredClone(documents.get(ref.path)) })
  const reads = []
  globalThis.joinFixture = {
    find(code) { return { empty: code !== 'ABC123', docs: code === 'ABC123' ? [snapshot({ path: 'groups/home', id: 'home' })] : [] } },
    read(ref) {
      reads.push(ref.path)
      if (ref.path === 'users/admin') {
        assert.ok(documents.get('groups/home').memberIds.includes('new'), 'no leer perfiles antes de pertenecer')
        assert.ok(documents.get('users/new').groupIds.includes('home'), 'perfil actualizado antes de leer otros')
        if (denyNotifications) throw new Error('Perfil no disponible')
      }
      return snapshot(ref)
    },
    async transact(callback) {
      const updates = []
      const result = await callback({ get: async ref => snapshot(ref), update: (ref, data) => updates.push([ref, data]) })
      if (denyCommit) throw new Error('permission-denied')
      for (const [ref, data] of updates) {
        const current = documents.get(ref.path)
        for (const [key, value] of Object.entries(data)) {
          current[key] = value?.union ? [...new Set([...(current[key] || []), value.union])] : value
        }
      }
      return result
    },
  }
  t.after(() => { delete globalThis.joinFixture })
  return { documents, reads }
}

test('una cuenta sin salas se une antes de leer perfiles ajenos y normaliza el código', async t => {
  const { documents } = fixture(t)
  let activated = false
  const id = await joinGroupByCode({}, 'new', ' abc123 ', {
    onJoined(profile, groupId) { assert.equal(groupId, 'home'); assert.deepEqual(profile.groupIds, ['home']); activated = true },
    notify(name, members) { assert.ok(activated); assert.equal(name, 'Nuevo'); assert.equal(members[0].id, 'admin') },
  })
  assert.equal(id, 'home')
  assert.deepEqual(documents.get('groups/home').memberIds, ['admin', 'new'])
})

test('un fallo al notificar no impide la unión ya guardada', async t => {
  fixture(t, { denyNotifications: true })
  t.mock.method(console, 'warn', () => {})
  assert.equal(await joinGroupByCode({}, 'new', 'ABC123', { notify() { throw new Error('Canal no disponible') } }), 'home')
})

test('si falla la escritura no queda una pertenencia parcial', async t => {
  const { documents, reads } = fixture(t, { denyCommit: true })
  await assert.rejects(joinGroupByCode({}, 'new', 'ABC123'), /permission-denied/)
  assert.deepEqual(documents.get('groups/home').memberIds, ['admin'])
  assert.deepEqual(documents.get('users/new').groupIds, [])
  assert.deepEqual(reads, [])
})

test('valida código inexistente y capacidad del grupo', async t => {
  fixture(t, { members: Array.from({ length: 10 }, (_, i) => `user-${i}`) })
  await assert.rejects(joinGroupByCode({}, 'new', 'bad'), /6 caracteres/)
  await assert.rejects(joinGroupByCode({}, 'new', 'ZZZ999'), /no encontrado/)
  await assert.rejects(joinGroupByCode({}, 'new', 'ABC123'), /máximo 10/)
})

test('repetir la unión repara el perfil sin duplicar miembros ni avisos', async t => {
  const { documents } = fixture(t, { members: ['admin', 'new'] })
  await joinGroupByCode({}, 'new', 'ABC123', { notify() { assert.fail('No reenviar aviso') } })
  assert.deepEqual(documents.get('groups/home').memberIds, ['admin', 'new'])
  assert.deepEqual(documents.get('users/new').groupIds, ['home'])
})

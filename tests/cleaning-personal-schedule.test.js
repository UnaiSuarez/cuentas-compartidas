import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCalendarDays, slotsForDate, autoAssignee, dayScheduleState, upcomingTurnsFor, preferredDayAt,
} from '../src/utils/calculateCleaningRotation.js'

// 2026-11-02 es lunes. Viernes del grupo = día 5.
const members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const base = {
  mode: 'auto', granularity: 'day', activeDays: [5], startDate: '2026-11-02', graceDays: 0,
  rotationOrder: ['a', 'b', 'c'], zones: [{ id: 'kitchen', label: 'Cocina', icon: 'x' }],
}
// Semanas: 06/11 → a, 13/11 → b, 20/11 → c, 27/11 → a …

test('sin horario personal todo funciona como antes (viernes)', () => {
  assert.equal(autoAssignee('2026-11-06', 'kitchen', members, base), 'a')
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, base), 'b')
  assert.equal(slotsForDate('2026-11-10', base, members).length, 0)
  assert.equal(slotsForDate('2026-11-06', base, members).length, 1)
})

test('día preferido: el turno de b cae el martes y la rotación no cambia', () => {
  const settings = { ...base, schedule: { b: { preferred: [{ from: '2026-11-02', day: 2 }] } } }
  assert.equal(slotsForDate('2026-11-13', settings, members).length, 0)   // ya no el viernes
  assert.equal(slotsForDate('2026-11-10', settings, members).length, 1)   // martes de esa semana
  assert.equal(autoAssignee('2026-11-10', 'kitchen', members, settings), 'b')
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, settings), null)
  // Los demás siguen en viernes
  assert.equal(autoAssignee('2026-11-06', 'kitchen', members, settings), 'a')
  assert.equal(autoAssignee('2026-11-20', 'kitchen', members, settings), 'c')
})

test('un cambio de preferencia solo vale desde su lunes, no reescribe el pasado', () => {
  const entries = [{ from: '2026-11-16', day: 2 }]
  assert.equal(preferredDayAt(entries, '2026-11-09'), null)
  assert.equal(preferredDayAt(entries, '2026-11-16'), 2)
  assert.equal(preferredDayAt([...entries, { from: '2026-12-07', day: null }], '2026-12-07'), null)
  const settings = { ...base, schedule: { b: { preferred: [{ from: '2026-11-16', day: 2 }] } } }
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, settings), 'b') // semana pasada intacta
  // b vuelve a tocar la semana del 30/11: con el cambio vigente cae el martes 1/12
  assert.equal(autoAssignee('2026-12-01', 'kitchen', members, settings), 'b')
  assert.equal(autoAssignee('2026-12-04', 'kitchen', members, settings), null)
})

test('cambio puntual: solo esa semana y dentro de lunes-domingo', () => {
  const settings = { ...base, schedule: { b: { moves: { '2026-11-13': '2026-11-11' } } } }
  assert.equal(autoAssignee('2026-11-11', 'kitchen', members, settings), 'b')
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, settings), null)
  const outside = { ...base, schedule: { b: { moves: { '2026-11-13': '2026-11-18' } } } }
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, outside), 'b') // se ignora
  // Un cambio de otra persona no afecta a la semana de b
  const other = { ...base, schedule: { a: { moves: { '2026-11-13': '2026-11-11' } } } }
  assert.equal(autoAssignee('2026-11-13', 'kitchen', members, other), 'b')
})

test('el calendario y el estado del día siguen el día personal', () => {
  const settings = { ...base, schedule: { b: { preferred: [{ from: '2026-11-02', day: 2 }] } } }
  const days = buildCalendarDays(settings, members, {}, new Date('2026-11-09T00:00:00'), 0, 6)
  const withSlots = days.filter(day => day.slots.length).map(day => [day.date, day.slots[0].assignedTo])
  assert.deepEqual(withSlots, [['2026-11-10', 'b']])
  assert.equal(dayScheduleState(new Date('2026-11-10T00:00:00'), settings, members), 'due')
  assert.equal(dayScheduleState(new Date('2026-11-13T00:00:00'), settings, members), null)
})

test('con varios días por semana o modo manual no se aplica', () => {
  const multi = { ...base, activeDays: [2, 5], schedule: { b: { preferred: [{ from: '2026-11-02', day: 3 }] } } }
  assert.equal(slotsForDate('2026-11-03', multi, members).length, 1)
  assert.equal(slotsForDate('2026-11-04', multi, members).length, 0)
  const manual = { ...base, mode: 'manual', schedule: { b: { preferred: [{ from: '2026-11-02', day: 2 }] } } }
  assert.equal(slotsForDate('2026-11-13', manual, members).length, 1)
})

test('granularidad por tarea: cada zona sigue a su responsable', () => {
  const zones = [{ id: 'kitchen', label: 'Cocina', icon: 'x' }, { id: 'bath', label: 'Baño', icon: 'y' }]
  const settings = { ...base, granularity: 'task', zones, schedule: { b: { preferred: [{ from: '2026-11-02', day: 2 }] } } }
  // semana 6/11: cocina→a (viernes), baño→b (martes 3/11 está antes de startDate? startDate 2/11, martes 3/11 ok)
  assert.equal(autoAssignee('2026-11-06', 'kitchen', members, settings), 'a')
  assert.equal(autoAssignee('2026-11-03', 'bath', members, settings), 'b')
  assert.equal(slotsForDate('2026-11-06', settings, members).map(s => s.slotId).join(), 'kitchen')
})

test('upcomingTurnsFor lista los próximos turnos con su fecha real', () => {
  const settings = { ...base, schedule: { b: { preferred: [{ from: '2026-11-02', day: 2 }] } } }
  const turns = upcomingTurnsFor('b', members, settings, '2026-11-09', 4)
  assert.deepEqual(turns.map(t => t.date), ['2026-11-10', '2026-12-01'])
})

/**
 * Motor de rotación y estado de "Limpieza en casa".
 *
 * Modelo:
 *   - El grupo elige qué días de la semana se limpia (`activeDays`, 1=lunes..7=domingo).
 *     Sin días elegidos (grupo recién creado / nunca configurado) el calendario
 *     no genera ninguna tarea — así empieza vacío en vez de rellenarse solo.
 *   - `startDate` se fija automáticamente la primera vez que se guardan los
 *     ajustes: la rotación cuenta ocurrencias de días activos desde ahí, nunca
 *     desde antes de que el grupo lo configurara.
 *   - Cada día activo genera siempre un slot por zona configurada
 *     (`cleaningSettings.zones`) — `granularity` ya NO decide si las zonas
 *     existen como unidades separadas (siempre lo son), solo decide quién
 *     las limpia: 'day' → la misma persona rota para todas las zonas de ese
 *     día; 'task' → cada zona rota de forma independiente (una persona
 *     distinta por zona). Esto permite, incluso en modo 'day', limpiar una
 *     zona un día y otra al siguiente dentro del margen de gracia, cada una
 *     registrada en su fecha real.
 *   - En modo 'auto' el asignado de un slot (día+zona) se calcula de forma
 *     determinista (rotación por nº de ocurrencia desde startDate) — NO
 *     requiere guardar nada en Firestore mientras esté pendiente.
 *   - En modo 'manual' el asignado se guarda explícitamente (alguien se apunta
 *     o el admin asigna); sin asignación, el slot queda "sin asignar".
 *   - Solo se crea un documento en /cleaningTasks cuando el estado se aparta
 *     de "pendiente" (se marca hecho, se falla, o en manual cuando hay
 *     asignación), igual que un calendario que solo anota excepciones.
 *
 *   - Horario personal (solo modo 'auto' y un único día activo por semana):
 *     la rotación NO cambia (quién limpia cada semana sale igual), solo el día
 *     de esa semana (lunes-domingo) en que cae el turno de cada persona:
 *       1) cambio puntual (`schedule[uid].moves[fechaBase] = fecha`), si lo hay;
 *       2) si no, su día preferido (`schedule[uid].preferred`, lista de
 *          `{ from: lunes, day: 1..7|null }`; vale el último con `from` <= lunes
 *          de esa semana, así un cambio nunca reescribe semanas pasadas);
 *       3) si no, el día del grupo.
 *     `settings.schedule` se reconstruye desde los documentos semanales de cada miembro.
 *
 * Doc de /groups/{groupId}/cleaningTasks/{date_slotId}:
 *   date, slotId, zoneId, zoneLabel, assignedTo, status ('pending'|'done'|'missed'),
 *   source ('auto'|'signup'|'recurring'|'admin'|'historical'), doneBy?, doneAt?, createdAt,
 *   justification?: { reason, submittedBy, approvals, deadline },
 *   checklist?: { [itemId]: { checked, checkedBy?, checkedAt? } } — progreso de la
 *     zona; al completarse todos los ítems del checklist de la zona, se marca
 *     'done' sola (ver useCleaning.toggleChecklistItem).
 */

import { addDays, format } from 'date-fns'
import { checklistForZone } from './cleaningChecklists.js'

export function dateStr(d) {
  return format(d, 'yyyy-MM-dd')
}

export function todayStr() {
  return dateStr(new Date())
}

export function taskKeyOf(date, slotId) {
  return `${date}_${slotId}`
}

// Zonas comunes de un piso compartido — las habitaciones quedan fuera a
// propósito, son espacio privado de cada persona, no parte del reparto de
// limpieza compartida.
export function defaultCleaningZones() {
  const zones = [
    { id: 'kitchen',  label: 'Cocina',   icon: '🍳' },
    { id: 'bathroom', label: 'Baño',     icon: '🚿' },
    { id: 'living',   label: 'Salón',    icon: '🛋️' },
    { id: 'hallway',  label: 'Pasillo',  icon: '🚪' },
  ]
  return zones.map(zone => ({ ...zone, checklist: checklistForZone(zone) }))
}

export function defaultCleaningSettings() {
  return {
    mode:          'auto',   // 'auto' | 'manual'
    granularity:   'day',    // 'day' (una persona para todo) | 'task' (una persona por tarea)
    zones:         defaultCleaningZones(),
    rotationOrder: [],       // uids; vacío = orden de groupMembers
    activeDays:    [],       // 1=lunes..7=domingo; vacío = calendario sin configurar (vacío)
    startDate:     null,     // 'YYYY-MM-DD'; se fija solo al guardar por primera vez / al cambiar activeDays
    graceDays:     0,        // días extra tras la fecha asignada antes de marcar 'missed' (modo permisivo)
    penalty: {
      enabled:    true,
      fine:       false,
      fineAmount: 2,
      escalationMode: 'add', // none | add | multiply; racha por persona, no por zona
      escalationValue: 1,
      recovery: { enabled: true, extraDays: 2, discountPercent: 50, requiresReview: true },
    },
  }
}

/** Convierte Date → día ISO (1=lunes..7=domingo). */
function isoWeekday(d) {
  const day = d.getDay()
  return day === 0 ? 7 : day
}

export function isActiveDay(dateObj, activeDays) {
  return (activeDays || []).includes(isoWeekday(dateObj))
}

/**
 * Estado visual de un día según el horario configurado (para pintar el
 * calendario), independiente de si hay una tarea concreta pendiente:
 *   'due'   → es un día programado (toca limpiar)
 *   'grace' → no toca hoy, pero cae dentro del margen de gracia de un día
 *             programado reciente (`cleaningSettings.graceDays`)
 *   null    → no configurado, anterior a startDate, o fuera de ambos casos
 */
export function dayScheduleState(dateObj, settings, members) {
  const { activeDays, startDate, graceDays } = settings
  if (!activeDays?.length || !startDate) return null
  if (dateObj < new Date(`${startDate}T00:00:00`)) return null
  const grace = Math.max(0, Number(graceDays) || 0)

  if (hasPersonalSchedule(settings, members)) {
    if (slotsForDate(dateStr(dateObj), settings, members).length) return 'due'
    for (let back = 1; back <= grace; back++) {
      if (slotsForDate(dateStr(addDays(dateObj, -back)), settings, members).length) return 'grace'
    }
    return null
  }

  if (isActiveDay(dateObj, activeDays)) return 'due'
  for (let back = 1; back <= grace; back++) {
    if (isActiveDay(addDays(dateObj, -back), activeDays)) return 'grace'
  }
  return null
}

/**
 * Nº de ocurrencia (0-based) de `dateKey` entre los días activos desde `startDate`.
 * null si el grupo no está configurado, la fecha es anterior al inicio, o ese
 * día de la semana no está activo.
 */
export function occurrenceIndex(dateKey, settings) {
  const { activeDays, startDate } = settings
  if (!startDate || !activeDays?.length) return null

  const target = new Date(`${dateKey}T00:00:00`)
  const start  = new Date(`${startDate}T00:00:00`)
  if (target < start) return null
  if (!isActiveDay(target, activeDays)) return null

  let count  = -1
  let cursor = start
  while (cursor <= target) {
    if (isActiveDay(cursor, activeDays)) count++
    cursor = addDays(cursor, 1)
  }
  return count
}

/**
 * Slots de un día: siempre uno por zona configurada, [] si ese día no toca
 * limpiar. `granularity` ya no decide si hay zonas separadas (las hay
 * siempre) — solo decide, en `autoAssignee`, si las rota la misma persona
 * ('day') o una distinta por zona ('task'). Cada slot lleva su `checklist`
 * resuelto (el propio de la zona, o uno por defecto vía `checklistForZone`).
 */
export function slotsForDate(dateKey, settings, members) {
  const dateObj = new Date(`${dateKey}T00:00:00`)
  if (!settings.startDate || dateObj < new Date(`${settings.startDate}T00:00:00`)) return []

  const toSlot = z => ({
    slotId: z.id, zoneId: z.id, zoneLabel: z.label, zoneIcon: z.icon,
    checklist: checklistForZone(z),
  })

  if (hasPersonalSchedule(settings, members)) {
    return (settings.zones || [])
      .filter(z => turnForSlot(dateKey, z.id, members, settings)?.date === dateKey)
      .map(toSlot)
  }

  if (!isActiveDay(dateObj, settings.activeDays)) return []
  return (settings.zones || []).map(toSlot)
}

function rotationOrderFor(settings, members) {
  return settings.rotationOrder?.length
    ? settings.rotationOrder.filter(uid => members.some(m => m.id === uid))
    : members.map(m => m.id)
}

function zoneOffsetFor(settings, slotId) {
  return settings.granularity === 'task'
    ? Math.max((settings.zones || []).findIndex(z => z.id === slotId), 0)
    : 0
}

/**
 * El horario personal solo se aplica con reparto automático y un único día de
 * limpieza por semana: con varios días por semana no hay un "turno semanal"
 * que mover y todo funciona como siempre.
 */
export function personalScheduleEnabled(settings) {
  return settings.mode !== 'manual' && settings.activeDays?.length === 1 && !!settings.startDate
}

function hasPersonalSchedule(settings, members) {
  return personalScheduleEnabled(settings) && Array.isArray(members) && members.length > 0
}

function weekMonday(dateObj) {
  return addDays(dateObj, -(isoWeekday(dateObj) - 1))
}

/** Último día preferido vigente para la semana que empieza en `mondayKey`. */
export function preferredDayAt(entries, mondayKey) {
  let day = null
  let latest = ''
  for (const entry of entries || []) {
    if (entry?.from && entry.from <= mondayKey && entry.from >= latest) {
      latest = entry.from
      day = Number(entry.day) >= 1 && Number(entry.day) <= 7 ? Number(entry.day) : null
    }
  }
  return day
}

/**
 * Turno de un slot en la semana (lunes-domingo) de `dateKey`:
 * quién limpia (sale de la rotación por la fecha base del grupo) y en qué
 * fecha cae según el horario personal de esa persona. null si esa semana aún
 * no cuenta (anterior a startDate).
 */
export function turnForSlot(dateKey, slotId, members, settings) {
  const monday = weekMonday(new Date(`${dateKey}T00:00:00`))
  const baseKey = dateStr(addDays(monday, settings.activeDays[0] - 1))
  const occ = occurrenceIndex(baseKey, settings)
  if (occ === null) return null

  const order = rotationOrderFor(settings, members)
  if (!order.length) return null
  const assignee = order[(occ + zoneOffsetFor(settings, slotId)) % order.length]

  const mondayKey = dateStr(monday)
  const sundayKey = dateStr(addDays(monday, 6))
  const personal = settings.schedule?.[assignee]
  const move = Object.hasOwn(personal?.weeklyMoves || {}, mondayKey)
    ? personal.weeklyMoves[mondayKey]
    : personal?.moves?.[baseKey]
  const day = preferredDayAt(personal?.preferred, mondayKey)
  const preferred = day ? dateStr(addDays(monday, day - 1)) : baseKey
  const usualDate = preferred < settings.startDate ? baseKey : preferred
  const moved = !!move && move >= mondayKey && move <= sundayKey && move >= settings.startDate
  const date = moved ? move : usualDate
  return { assignee, date, usualDate, moved, baseKey, mondayKey, sundayKey }
}

/** Próximos turnos de `uid` (semana de lunes a domingo, fecha actual y base del grupo). */
export function upcomingTurnsFor(uid, members, settings, fromKey, weeks = 8) {
  if (!hasPersonalSchedule(settings, members)) return []
  const start = weekMonday(new Date(`${fromKey}T00:00:00`))
  const turns = []
  for (let w = 0; w < weeks; w++) {
    const probe = dateStr(addDays(start, w * 7))
    const mine = (settings.zones || [])
      .map(z => turnForSlot(probe, z.id, members, settings))
      .filter(turn => turn?.assignee === uid)
    if (mine.length) turns.push({ ...mine[0], zoneCount: mine.length })
  }
  return turns
}

/** uid asignado por rotación determinista (modo automático, sin estado guardado). */
export function autoAssignee(dateKey, slotId, members, settings) {
  if (!members.length) return null
  if (personalScheduleEnabled(settings)) {
    const turn = turnForSlot(dateKey, slotId, members, settings)
    return turn && turn.date === dateKey ? turn.assignee : null
  }

  const occ = occurrenceIndex(dateKey, settings)
  if (occ === null) return null

  const order = rotationOrderFor(settings, members)
  if (!order.length) return null

  const idx = (occ + zoneOffsetFor(settings, slotId)) % order.length
  return order[idx]
}

/** Asignado efectivo de un slot: doc guardado (si existe) o rotación automática. */
export function resolveAssignee(task, dateKey, slotId, members, settings) {
  if (task?.assignmentCleared) return null
  if (settings.mode === 'manual') return task?.assignedTo ?? null
  return task?.assignedTo ?? autoAssignee(dateKey, slotId, members, settings)
}

export function resolveStatus(task) {
  return task?.status || 'pending'
}

/**
 * Construye los días a mostrar en el calendario con sus slots resueltos.
 * @returns [{ date, dateObj, slots: [{ slotId, zoneId, zoneLabel, zoneIcon, taskKey, assignedTo, status, task }] }]
 */
export function buildCalendarDays(settings, members, tasksByKey, centerDate, daysBefore, daysAfter) {
  const days = []
  for (let offset = -daysBefore; offset <= daysAfter; offset++) {
    const d   = addDays(centerDate, offset)
    const key = dateStr(d)
    const regularSlots = slotsForDate(key, settings, members).map(slot => {
      const taskKey    = taskKeyOf(key, slot.slotId)
      const task       = tasksByKey[taskKey] || null
      const assignedTo = resolveAssignee(task, key, slot.slotId, members, settings)
      return { ...slot, checklist: task?.checklistItems || slot.checklist, taskKey, date: key, assignedTo, status: resolveStatus(task), task }
    })
    const historicalSlots = Object.values(tasksByKey)
      .filter(task => task.date === key && !regularSlots.some(slot => slot.slotId === task.slotId))
      .map(task => {
        const zone = settings.zones?.find(item => item.id === task.slotId)
        return {
          slotId: task.slotId, zoneId: task.zoneId, zoneLabel: task.zoneLabel,
          zoneIcon: zone?.icon || '🧹', taskKey: taskKeyOf(key, task.slotId), date: key,
          assignedTo: task.assignedTo, status: resolveStatus(task), task,
          checklist: task.checklistItems || checklistForZone(zone || { id: task.slotId, label: task.zoneLabel }),
        }
      })
    days.push({ date: key, dateObj: d, slots: [...regularSlots, ...historicalSlots] })
  }
  return days
}

/** Revisiones antiguas y sus reintentos no desaparecen al salir de la ventana del cron. */
export function includeOutstandingCheckDisputes(days, settings, members, tasksByKey, today) {
  const seen = new Set(days.map(day => day.date))
  const result = [...days]
  for (const task of Object.values(tasksByKey)) {
    if (!task.checkDispute || !task.date || task.date > today || seen.has(task.date)
      || !(task.status === 'pending' || (task.status === 'missed' && task.finePending))) continue
    result.push(...buildCalendarDays(settings, members, tasksByKey, new Date(`${task.date}T00:00:00`), 0, 0))
    seen.add(task.date)
  }
  return result.sort((a,b) => a.date.localeCompare(b.date))
}

/**
 * Estadísticas por miembro a partir de los documentos guardados
 * (solo existen para slots ya completados/fallados).
 */
export function computeCleaningStats(cleaningTasks, members) {
  const stats = {}
  members.forEach(m => { stats[m.id] = { done: 0, missed: 0, streak: 0 } })

  const sorted = [...cleaningTasks].sort((a, b) => a.date.localeCompare(b.date))

  sorted.forEach(t => {
    if (!t.assignedTo || !stats[t.assignedTo]) return
    if (t.status === 'done')   stats[t.assignedTo].done++
    if (t.status === 'missed') stats[t.assignedTo].missed++
  })

  // Racha actual = tareas completadas consecutivas más recientes (sin ningún fallo después)
  members.forEach(m => {
    const mine = sorted.filter(t => t.assignedTo === m.id).reverse()
    let streak = 0
    for (const t of mine) {
      if (t.status === 'done') streak++
      else break
    }
    stats[m.id].streak = streak
  })

  return stats
}

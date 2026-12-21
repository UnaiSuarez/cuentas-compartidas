import { useState, useMemo } from 'react'
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, addMonths,
  isToday, isSameMonth, differenceInCalendarDays, format,
} from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, Check, X as XIcon } from 'lucide-react'
import { buildCalendarDays, dayScheduleState } from '../../utils/calculateCleaningRotation'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** Agrupa los slots de un día por responsable, en el orden en que aparecen (para no repetir el nombre por cada zona). */
function groupSlotsByAssignee(slots) {
  const order = []
  const map = {}
  slots.forEach(slot => {
    const key = slot.assignedTo || '__unassigned__'
    if (!map[key]) { map[key] = []; order.push(key) }
    map[key].push(slot)
  })
  return order.map(key => ({ assignedTo: key === '__unassigned__' ? null : key, slots: map[key] }))
}

export default function CleaningCalendar({ settings, members, tasksByKey, selectedDate, onSelectDate }) {
  const [monthOffset, setMonthOffset] = useState(0)

  const monthDate = useMemo(() => addMonths(new Date(), monthOffset), [monthOffset])
  const gridStart = useMemo(
    () => startOfWeek(startOfMonth(monthDate), { weekStartsOn: 1, locale: es }),
    [monthDate]
  )
  const gridEnd = useMemo(
    () => endOfWeek(endOfMonth(monthDate), { weekStartsOn: 1, locale: es }),
    [monthDate]
  )
  const totalDays = differenceInCalendarDays(gridEnd, gridStart) + 1

  const days = useMemo(
    () => buildCalendarDays(settings, members, tasksByKey, gridStart, 0, totalDays - 1),
    [settings, members, tasksByKey, gridStart, totalDays]
  )

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between mb-3">
        <button aria-label="Mes anterior" onClick={() => setMonthOffset(o => o - 1)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all">
          <ChevronLeft size={16}/>
        </button>
        <p className="text-sm text-slate-300 font-medium capitalize">
          {format(monthDate, 'MMMM yyyy', { locale: es })}
        </p>
        <button aria-label="Mes siguiente" onClick={() => setMonthOffset(o => o + 1)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all">
          <ChevronRight size={16}/>
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1">
        {WEEKDAY_LABELS.map(d => (
          <div key={d} className="text-center text-[10px] text-slate-500 uppercase">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map(day => {
          const inMonth      = isSameMonth(day.dateObj, monthDate)
          const isSelected   = selectedDate === day.date
          const todayCell    = isToday(day.dateObj)
          const scheduleState = dayScheduleState(day.dateObj, settings, members)
          return (
            <button
              key={day.date}
              aria-label={`${format(day.dateObj, "d 'de' MMMM yyyy", { locale: es })}${day.slots.length ? ', con tareas de limpieza' : ''}`}
              aria-pressed={selectedDate === day.date}
              onClick={() => onSelectDate(day.date)}
              className={`calendar-day min-w-0 flex flex-col items-start gap-0.5 p-1 rounded-lg min-h-[56px] text-left transition-all
                         ${!inMonth ? 'opacity-30' : ''}
                         ${isSelected ? 'bg-blue-600/20 border border-blue-500/40'
                           : todayCell ? 'bg-slate-800/70 border border-slate-700/60'
                           : scheduleState === 'due' ? 'bg-blue-500/10 border border-blue-500/20'
                           : scheduleState === 'grace' ? 'bg-amber-500/10 border border-amber-500/20'
                           : 'bg-slate-800/30 border border-transparent hover:bg-slate-800/60'}`}
            >
              <span className={`text-xs font-semibold ${todayCell ? 'text-blue-400' : 'text-white'}`}>
                {format(day.dateObj, 'd')}
              </span>
              <div className="flex flex-col gap-1 w-full">
                {groupSlotsByAssignee(day.slots).map(group => {
                  const member = members.find(m => m.id === group.assignedTo)
                  return (
                    <div key={group.assignedTo || 'unassigned'} className="w-full leading-tight">
                      <p className="text-[10px] sm:text-xs truncate text-slate-300">
                        {member?.name?.split(' ')[0] || (group.assignedTo ? '?' : 'Sin asignar')}
                      </p>
                      <p className={`sm:hidden text-[11px] mt-1 ${group.slots.some(slot => slot.status === 'missed') ? 'text-red-300' : 'text-slate-300'}`}>
                        {group.slots.filter(slot => slot.status === 'done').length}/{group.slots.length}
                      </p>
                      <div className="hidden sm:flex flex-wrap items-center gap-x-1 gap-y-0.5 mt-0.5">
                        {group.slots.map(slot => (
                          <span key={slot.slotId} title={slot.zoneLabel} className="flex items-center gap-0.5">
                            {slot.status === 'done'   && <Check size={7} className="text-emerald-400 shrink-0"/>}
                            {(slot.status === 'missed' || slot.status === 'justification_pending') && <XIcon size={7} className="text-red-400 shrink-0"/>}
                            {slot.status === 'pending' && (
                              <span className="w-1 h-1 rounded-full shrink-0"
                                style={{ backgroundColor: member?.color || '#475569' }}/>
                            )}
                            <span className="text-[9px] leading-none">{slot.zoneIcon}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </button>
          )
        })}
      </div>

      <p className="sm:hidden mt-3 text-xs text-slate-300">Hechas / zonas asignadas. Toca un día para ver responsables, checks y descripciones completos.</p>

      {settings.activeDays?.length > 0 && (
        <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-800/60 text-[10px] text-slate-500">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-500/30 border border-blue-500/40"/> Día programado</span>
          {Number(settings.graceDays) > 0 && (
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-amber-500/30 border border-amber-500/40"/> Margen de gracia</span>
          )}
        </div>
      )}
    </div>
  )
}

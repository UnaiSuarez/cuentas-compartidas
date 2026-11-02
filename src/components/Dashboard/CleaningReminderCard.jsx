import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { SprayCan, ChevronRight } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { buildCalendarDays, taskKeyOf, todayStr } from '../../utils/calculateCleaningRotation'

const LOOKAHEAD_DAYS = 13 // hoy + próximas ~2 semanas, suficiente para "qué días le quedan"
const PENDING_STATUSES = ['pending', 'justification_pending']

/**
 * Aviso en el Dashboard: a quién le toca limpiar (hoy, o el próximo día
 * pendiente si hoy no toca) y, si el usuario tiene turnos propios por
 * delante, qué días le quedan. No se muestra si Limpieza no está
 * configurada o no hay nada pendiente en las próximas dos semanas.
 */
export default function CleaningReminderCard() {
  const { userProfile, groupMembers, cleaningTasks, cleaningSettings } = useApp()

  const days = useMemo(() => {
    if (!cleaningSettings.activeDays?.length || !cleaningSettings.startDate) return []
    const tasksByKey = {}
    cleaningTasks.forEach(t => { tasksByKey[taskKeyOf(t.date, t.slotId)] = t })
    return buildCalendarDays(cleaningSettings, groupMembers, tasksByKey, new Date(), 0, LOOKAHEAD_DAYS)
  }, [cleaningSettings, cleaningTasks, groupMembers])

  const nameOf = uid => groupMembers.find(m => m.id === uid)?.name?.split(' ')[0] || null

  const pendingSlots = useMemo(
    () => days.flatMap(d => d.slots.filter(s => PENDING_STATUSES.includes(s.status))),
    [days]
  )

  if (!pendingSlots.length) return null

  const today     = todayStr()
  const nextDate  = pendingSlots[0].date
  const nextSlots = pendingSlots.filter(s => s.date === nextDate)
  const isToday   = nextDate === today

  const dateLabel = isToday
    ? 'Hoy'
    : format(new Date(`${nextDate}T00:00:00`), "EEEE d 'de' MMMM", { locale: es })

  const whoText = [...new Set(nextSlots.map(s => s.assignedTo))]
    .map(uid => (uid === userProfile?.id ? 'ti' : nameOf(uid) || 'nadie (sin asignar)'))
    .join(', ')

  const myUpcoming = [...new Set(pendingSlots
    .filter(s => s.assignedTo === userProfile?.id)
    .map(s => s.date))]

  return (
    <Link
      to="/limpieza"
      className="glass rounded-2xl p-4 flex items-center gap-3 hover:bg-slate-800/60 transition-all"
    >
      <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
        <SprayCan size={18} className="text-blue-400"/>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-white capitalize">
          {dateLabel} le toca limpiar a <span className="font-semibold">{whoText}</span>
          {nextSlots.length === 1 && nextSlots[0].zoneLabel ? ` · ${nextSlots[0].zoneLabel}` : ''}
        </p>
        {myUpcoming.length > 0 && (
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Tus próximos días: {myUpcoming.slice(0, 4).map(d =>
              format(new Date(`${d}T00:00:00`), 'EEE d MMM', { locale: es })
            ).join(', ')}
          </p>
        )}
      </div>
      <ChevronRight size={16} className="text-slate-600 shrink-0"/>
    </Link>
  )
}

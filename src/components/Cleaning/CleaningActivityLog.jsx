import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ClipboardList, ChevronDown, ChevronUp, Check, Flag, FileText, ThumbsUp, UserPlus, UserMinus, Undo2, X, CalendarPlus } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { mergeRewardActivity } from '../../utils/cleaningRewardDisplay'

const EVENT = {
  reward_settings: { label: 'actualizó los ajustes de compensaciones', Icon: ClipboardList, color: 'text-blue-300' },
  reward_submitted: { label: 'presentó una tarea extra', Icon: FileText, color: 'text-amber-300' },
  reward_approved: { label: 'aprobó una compensación', Icon: Check, color: 'text-emerald-300' },
  reward_rejected: { label: 'rechazó una compensación', Icon: X, color: 'text-red-300' },
  reward_disputed: { label: 'puso en duda una tarea extra', Icon: Flag, color: 'text-amber-300' },
  reward_review_resolved: { label: 'resolvió una duda de compensación', Icon: Check, color: 'text-blue-300' },
  reward_corrected: { label: 'corrigió una compensación como admin', Icon: Undo2, color: 'text-blue-300' },
  reward_streak: { label: 'registró una bonificación por racha', Icon: Check, color: 'text-emerald-300' },
  reward_streak_invalidated: { label: 'retiró una bonificación al invalidarse la racha', Icon: Undo2, color: 'text-amber-300' },
  reward_withdrawn: { label: 'retiró un descuento de compensación', Icon: Undo2, color: 'text-amber-300' },
  check_review_submitted: { label: 'planteó una duda sobre checks', Icon: Flag, color: 'text-amber-300' },
  check_review_accepted: { label: 'aceptó una duda sobre checks', Icon: Check, color: 'text-amber-300' },
  check_review_rejected: { label: 'descartó una duda sobre checks', Icon: X, color: 'text-slate-300' },
  checks_disputed: { label: 'puso en duda checks concretos', Icon: Flag, color: 'text-amber-300' },
  recovery_admin_approved: { label: 'validó una recuperación como administrador', Icon: Check, color: 'text-blue-300' },
  recovery_submitted: { label: 'solicitó recuperar parte de una multa', Icon: FileText, color: 'text-amber-400' },
  recovery_vote: { label: 'confirmó los mínimos de recuperación', Icon: ThumbsUp, color: 'text-emerald-400' },
  recovery_approved: { label: 'completó la aprobación de una recuperación', Icon: Check, color: 'text-emerald-400' },
  recovery_rejected: { label: 'rebatió una recuperación', Icon: X, color: 'text-red-400' },
  claimed: { label: 'se apuntó', Icon: UserPlus, color: 'text-blue-400' },
  recurring_claimed: { label: 'creó una asignación repetida', Icon: UserPlus, color: 'text-blue-400' },
  assigned: { label: 'asignó la tarea', Icon: UserPlus, color: 'text-blue-400' },
  reassigned: { label: 'reasignó la tarea', Icon: UserPlus, color: 'text-blue-400' },
  unassigned: { label: 'quitó la asignación', Icon: UserMinus, color: 'text-slate-400' },
  done: { label: 'marcó la tarea como hecha', Icon: Check, color: 'text-emerald-400' },
  historical_done: { label: 'registró una limpieza pasada', Icon: Check, color: 'text-emerald-400' },
  historical_missed: { label: 'registró una limpieza pasada como no hecha', Icon: X, color: 'text-red-400' },
  extra_added: { label: 'añadió un día extra de limpieza', Icon: CalendarPlus, color: 'text-blue-400' },
  missed: { label: 'marcó la tarea como no hecha', Icon: X, color: 'text-red-400' },
  missed_corrected: { label: 'corrigió un fallo', Icon: Undo2, color: 'text-slate-400' },
  reopened: { label: 'deshizo una zona ya hecha, para rehacerla', Icon: Undo2, color: 'text-slate-400' },
  disputed: { label: 'puso en duda la confirmación', Icon: Flag, color: 'text-amber-400' },
  justification_submitted: { label: 'presentó un justificante', Icon: FileText, color: 'text-amber-400' },
  justification_vote: { label: 'aprobó el justificante', Icon: ThumbsUp, color: 'text-emerald-400' },
  justification_approved: { label: 'aprobó el justificante final', Icon: ThumbsUp, color: 'text-emerald-400' },
  justification_rejected: { label: 'rechazó el justificante', Icon: X, color: 'text-red-400' },
  justification_expired: { label: 'cerró un justificante sin aprobar', Icon: X, color: 'text-red-400' },
}

export default function CleaningActivityLog({ activity: storedActivity, members, rewards = [], reviews = [] }) {
  const [open, setOpen] = useState(false)
  const activity = mergeRewardActivity(storedActivity, rewards, reviews)
  if (!activity.length) return null

  const memberName = uid => members.find(member => member.id === uid)?.name || 'Alguien'

  return (
    <div className="glass rounded-2xl p-5">
      <button onClick={() => setOpen(value => !value)} className="flex w-full items-center justify-between">
        <div className="flex items-center gap-2">
          <ClipboardList size={16} className="text-blue-400"/>
          <div className="text-left">
            <p className="text-sm font-semibold text-white">Registro de actividad</p>
            <p className="text-xs text-slate-500">{activity.length} {activity.length === 1 ? 'evento' : 'eventos'}</p>
          </div>
        </div>
        {open ? <ChevronUp size={16} className="text-slate-400"/> : <ChevronDown size={16} className="text-slate-400"/>}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="mt-4 max-h-96 space-y-1.5 overflow-y-auto border-t border-slate-800 pt-4">
              {activity.map(event => {
                const item = EVENT[event.type] || { label: 'actualizó la tarea', Icon: ClipboardList, color: 'text-slate-400' }
                const eventDate = event.createdAt?.toDate?.() || (event.createdAt instanceof Date ? event.createdAt : null)
                const day = event.date ? format(new Date(`${event.date}T00:00:00`), 'd MMM', { locale: es }) : ''
                const timestamp = eventDate ? format(eventDate, 'd MMM, HH:mm', { locale: es }) : day
                return (
                  <div key={event.id} className="rounded-xl bg-slate-800/40 p-2.5">
                    <div className="flex items-start gap-2">
                      <item.Icon size={14} className={`mt-0.5 shrink-0 ${item.color}`}/>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-200">
                          <span className="font-medium text-white">{event.actorName || 'Sistema'}</span> {item.label}
                        </p>
                        <p className="truncate text-xs text-slate-500">{event.zoneLabel} ({day}) · {timestamp}</p>
                        {event.type === 'reassigned' && <p className="text-xs text-slate-500">{memberName(event.previousAssignedTo)} → {memberName(event.assignedTo)}</p>}
                        {event.reason && <p className="mt-1 text-xs text-amber-200/80">“{event.reason}”</p>}
                        {event.type?.startsWith('reward_') && <p className="text-xs text-slate-300">Persona: {event.subjectName || memberName(event.assignedTo)}</p>}
                        {event.checkLabels?.length > 0 && <p className="mt-1 text-xs text-slate-300">Checks: {event.checkLabels.join(', ')}</p>}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

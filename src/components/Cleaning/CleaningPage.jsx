import { useState, useEffect, useMemo, useRef, createElement } from 'react'
import { motion } from 'framer-motion'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { SlidersHorizontal, Check, UserPlus, UserMinus, X, CalendarOff, Undo2, Flag, CalendarRange, FileText, ThumbsUp, ThumbsDown } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCleaning } from '../../hooks/useCleaning'
import { buildCalendarDays, slotsForDate, taskKeyOf, todayStr } from '../../utils/calculateCleaningRotation'
import { getAvatarByKey } from '../../assets/avatars'
import Confetti from '../Common/Confetti'
import CleaningCalendar from './CleaningCalendar'
import CleaningStats from './CleaningStats'
import CleaningSettingsPanel from './CleaningSettingsPanel'
import CleaningMySchedule from './CleaningMySchedule'
import CleaningFinesLog from './CleaningFinesLog'
import CleaningActivityLog from './CleaningActivityLog'
import CleaningRecoveryPanel from './CleaningRecoveryPanel'
import CleaningRewardsPanel from './CleaningRewardsPanel'
import CleaningCheckReviews from './CleaningCheckReviews'
import { useCleaningRecovery } from '../../hooks/useCleaningRecovery'
import { RecurringClaimModal, JustificationModal, HistoricalCleaningModal } from './CleaningActionModals'

const STATUS_LABEL = {
  pending: null,
  done:    { text: '✅ Hecho', cls: 'text-emerald-400' },
  missed:  { text: '❌ No se hizo', cls: 'text-red-400' },
  justification_pending: { text: '❌ No hecha · en revisión', cls: 'text-red-400' },
  excused: { text: '✓ Justificado', cls: 'text-blue-400' },
}

export function SlotCard({ slot, selectedDate, members, isAdmin, myUid, mode, onDone, onToggleChecklistItem, onClaim, onClaimRecurring, onJustify, onVoteJustification, onAssign, onUnassign, onUndo, onDispute, onDisputeChecks, onReportChecks, checkReviews = [], onReopen, submitting }) {
  const [assigning, setAssigning] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [selectedChecks, setSelectedChecks] = useState([])
  const [reviewReason, setReviewReason] = useState('')
  const [reviewError, setReviewError] = useState('')
  const member = members.find(m => m.id === slot.assignedTo)
  const Av = member ? getAvatarByKey(member.avatar) : null
  const status = STATUS_LABEL[slot.status]
  const isMine = slot.assignedTo === myUid
  const justification = slot.task?.justification
  const requiredVoterIds = justification?.requiredVoterIds || members.filter(member => member.id !== justification?.submittedBy).map(member => member.id)
  const approvedVoterIds = Object.keys(justification?.approvals || {})
  const pendingReviewers = requiredVoterIds.filter(uid => !approvedVoterIds.includes(uid)).map(uid => members.find(member => member.id === uid)?.name || 'Alguien')
  const canVoteJustification = slot.status === 'justification_pending' && requiredVoterIds.includes(myUid) && !approvedVoterIds.includes(myUid) && !justification?.rejections?.[myUid]

  const hasChecklist = slot.checklist?.length > 0
  const checkedCount = hasChecklist ? slot.checklist.filter(item => slot.task?.checklist?.[item.id]?.checked).length : 0
  const canToggleChecklist = slot.status === 'pending' && slot.assignedTo && (isMine || isAdmin)

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className="flex flex-col gap-2 p-4 rounded-xl bg-slate-800/40"
    >
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-2xl shrink-0">{slot.zoneIcon}</span>
      <div className="flex-1 min-w-24">
        <p className="text-white text-sm font-medium truncate">{slot.zoneLabel}</p>
        {member ? (
          <div className="flex items-center gap-1.5 mt-0.5">
            <div className="w-4 h-4 shrink-0">{Av && createElement(Av, { state: 'normal', color: member.color || '#2563eb', size: 16 })}</div>
            <p className="text-slate-400 text-xs truncate">{member.name}{isMine && ' (tú)'}</p>
          </div>
        ) : (
          <p className="text-slate-500 text-xs mt-0.5">Sin asignar</p>
        )}
        {slot.status === 'justification_pending' && (
          <p className="mt-1 text-xs text-amber-300/80 truncate">
            Aprobado {approvedVoterIds.length}/{requiredVoterIds.length}{pendingReviewers.length ? ` · faltan ${pendingReviewers.join(', ')}` : ''}
          </p>
        )}
        {selectedDate && slot.date !== selectedDate && (
          <p className="mt-0.5 text-[10px] text-amber-500/80">
            Pendiente desde el {format(new Date(`${slot.date}T00:00:00`), "d 'de' MMMM", { locale: es })} · margen de gracia
          </p>
        )}
      </div>

      {status && <span className={`text-xs font-medium shrink-0 ${status.cls}`}>{status.text}</span>}

      <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap justify-start sm:justify-end">
        {slot.status === 'done' && (isAdmin || hasChecklist) && (
          <button onClick={() => {
            if (!hasChecklist) return onDispute(slot)
            setReviewing(value => !value); setSelectedChecks([]); setReviewReason(''); setReviewError('')
          }} disabled={submitting} aria-expanded={hasChecklist ? reviewing : undefined} title="Poner en duda checks concretos"
            className="flex items-center gap-2 min-h-11 px-3 text-xs text-amber-300 hover:bg-amber-500/10 rounded-lg transition-all">
            <Flag size={14}/>{isAdmin && hasChecklist ? 'Revisar checks' : 'Poner en duda'}
          </button>
        )}

        {slot.status === 'done' && (isMine || isAdmin) && (
          <button onClick={() => onReopen(slot)} disabled={submitting} title="Deshacer y volver a empezar el checklist"
            className="flex items-center gap-1 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300
                       px-3 py-1.5 rounded-lg transition-all disabled:opacity-50">
            <Undo2 size={13}/> Deshacer
          </button>
        )}

        {slot.status === 'missed' && (isMine || isAdmin) && (
          <button onClick={() => onUndo(slot)} disabled={submitting} title="Sí lo hice, deshacer el fallo"
            className="flex items-center gap-1 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300
                       px-3 py-1.5 rounded-lg transition-all disabled:opacity-50">
            <Undo2 size={13}/> Sí lo hice
          </button>
        )}

        {slot.status === 'pending' && slot.assignedTo && (isMine || isAdmin) && !hasChecklist && (
          <button onClick={() => onDone(slot)} disabled={submitting}
            title={!isMine ? 'Marcar como hecho en nombre de esta persona' : undefined}
            className="flex items-center gap-1 text-xs bg-emerald-600/20 text-emerald-400 border border-emerald-500/30
                       px-3 py-1.5 rounded-lg hover:bg-emerald-600/30 transition-all disabled:opacity-50">
            <Check size={13}/> Hecho
          </button>
        )}

        {canToggleChecklist && hasChecklist && (
          <span className="text-xs text-slate-500 shrink-0">
            Faltan {slot.checklist.length - checkedCount} de {slot.checklist.length}
          </span>
        )}

        {slot.status === 'pending' && mode === 'manual' && !slot.assignedTo && (
          <>
            <button onClick={() => onClaim(slot)} disabled={submitting}
              className="flex items-center gap-1 text-xs bg-blue-600/20 text-blue-400 border border-blue-500/30
                         px-3 py-1.5 rounded-lg hover:bg-blue-600/30 transition-all disabled:opacity-50">
              <UserPlus size={13}/> Apuntarme
            </button>
            <button onClick={() => onClaimRecurring(slot)} disabled={submitting} title="Apuntarme de forma repetida"
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-700 hover:text-blue-400 transition-all disabled:opacity-50">
              <CalendarRange size={14}/>
            </button>
          </>
        )}

        {slot.status === 'pending' && isMine && (
          <button onClick={() => onJustify(slot)} disabled={submitting}
            className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-600/10 px-3 py-1.5 text-xs text-amber-400 transition-all hover:bg-amber-600/20 disabled:opacity-50">
            <FileText size={13}/> Justificar
          </button>
        )}

        {canVoteJustification && (
          <div className="flex items-center gap-1">
            <button onClick={() => onVoteJustification(slot, true)} disabled={submitting} title="Aprobar justificante"
              className="rounded-lg p-1.5 text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50"><ThumbsUp size={14}/></button>
            <button onClick={() => onVoteJustification(slot, false)} disabled={submitting} title="Rechazar justificante"
              className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/10 disabled:opacity-50"><ThumbsDown size={14}/></button>
          </div>
        )}

        {slot.status === 'pending' && mode === 'manual' && isMine && (
          <button onClick={() => onUnassign(slot)} disabled={submitting}
            className="flex items-center gap-1 text-xs bg-slate-700 hover:bg-slate-600 text-slate-300
                       px-3 py-1.5 rounded-lg transition-all disabled:opacity-50">
            <UserMinus size={13}/> Cancelar apunte
          </button>
        )}

        {isAdmin && slot.assignedTo && !(slot.status === 'pending' && mode === 'manual' && isMine) && (
          <button onClick={() => onUnassign(slot)} disabled={submitting}
            className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all" title="Quitar asignación y restablecer tarea">
            <UserMinus size={14}/>
          </button>
        )}

        {/* Admin: asignar/reasignar en cualquier modo y estado, para poder corregir días antiguos */}
        {isAdmin && (
          <div className="relative">
            <button onClick={() => setAssigning(a => !a)}
              className="text-xs px-2 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-lg transition-all">
              {assigning ? <X size={13}/> : slot.assignedTo ? 'Reasignar' : 'Asignar'}
            </button>
            {assigning && (
              <div className="absolute right-0 top-full mt-1 z-10 bg-slate-800 border border-slate-700 rounded-xl p-1.5 w-40 shadow-xl">
                {members.map(m => (
                  <button key={m.id} onClick={() => { onAssign(slot, m.id); setAssigning(false) }}
                    className="w-full text-left text-xs px-2 py-1.5 rounded-lg text-slate-300 hover:bg-slate-700 hover:text-white transition-all">
                    {m.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>

      {slot.status === 'done' && hasChecklist && (
        reviewing ? <form className="space-y-3 border-t border-slate-700 pt-3" onSubmit={async event => {
          event.preventDefault(); setReviewError('')
          try { if (await (isAdmin ? onDisputeChecks : onReportChecks)(slot, selectedChecks, reviewReason)) setReviewing(false) }
          catch (cause) { setReviewError(cause.message) }
        }}>
          <p className="text-sm text-slate-200">{isAdmin ? 'Selecciona solo los checks que no se han hecho. El resto se mantiene completado. Si el plazo ya pasó, la multa solo tendrá en cuenta los checks seleccionados.' : 'Selecciona los checks que quieres poner en duda y explica el motivo. El administrador los revisará; hasta entonces se mantienen la tarea y su importe.'}</p>
          <fieldset className="space-y-1"><legend className="text-sm text-slate-300 mb-2">Checks que pones en duda</legend>
            {slot.checklist.map(item => <label key={item.id} className="flex items-start gap-3 py-2 text-sm text-slate-200 cursor-pointer">
              <input type="checkbox" disabled={submitting} checked={selectedChecks.includes(item.id)} className="mt-1 accent-amber-500"
                onChange={event => setSelectedChecks(previous => event.target.checked ? [...previous,item.id] : previous.filter(id => id !== item.id))}/>
              <span>{item.label}{item.tip && <span className="block mt-1 text-slate-400">{item.tip}</span>}</span>
            </label>)}
          </fieldset>
          <label className="block text-sm text-slate-300">Motivo de la revisión
            <textarea required maxLength={500} rows={2} value={reviewReason} disabled={submitting} onChange={event => setReviewReason(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white"/>
          </label>
          {reviewError && <p role="alert" className="text-sm text-red-300">{reviewError}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={submitting || !selectedChecks.length || !reviewReason.trim()} className="min-h-11 rounded-lg bg-amber-700 px-4 py-2 text-sm text-white disabled:opacity-50">Poner en duda {selectedChecks.length} {selectedChecks.length === 1 ? 'check' : 'checks'}</button>
            <button type="button" disabled={submitting} onClick={() => setReviewing(false)} className="min-h-11 rounded-lg bg-slate-700 px-4 py-2 text-sm text-white">Cancelar revisión</button>
          </div>
        </form> : <details className="border-t border-slate-700 pt-2">
          <summary className="cursor-pointer py-2 text-sm text-slate-300">Ver {slot.checklist.length} checks realizados</summary>
          <ul className="space-y-2 py-2 text-sm text-slate-300">{slot.checklist.map(item => <li key={item.id} className="flex gap-2"><Check size={16} className="shrink-0 text-emerald-400 mt-0.5"/><span>{item.label}</span></li>)}</ul>
        </details>
      )}
      {slot.task?.checkDispute && <p className="text-sm text-amber-200">Checks cuestionados por {slot.task.checkDispute.byName}: {slot.task.checkDispute.checks.map(item => item.label).join(', ')}. Motivo: {slot.task.checkDispute.reason}</p>}
      {checkReviews.some(review => review.taskKey === slot.taskKey && review.status === 'pending') && <p role="status" className="text-sm text-amber-200">Hay una duda pendiente del administrador. Puedes verla en «Dudas sobre checks».</p>}

      {/* Checklist de la zona: hasta que no estén todos los pasos marcados no se puede dar por limpia.
          Solo se muestra mientras está pendiente — al completarse pasa a 'done' sola. */}
      {slot.status === 'pending' && hasChecklist && (
        <div className="sm:pl-9 space-y-1.5">
          {slot.checklist.map(item => {
            const checked = !!slot.task?.checklist?.[item.id]?.checked
            return (
              <label key={item.id}
                className={`flex items-start gap-3 py-2 text-sm ${canToggleChecklist ? 'cursor-pointer text-slate-300' : 'text-slate-400'}`}>
                <input
                  type="checkbox" checked={checked} disabled={submitting || !canToggleChecklist}
                  onChange={e => onToggleChecklistItem(slot, item.id, e.target.checked)}
                  className="w-3.5 h-3.5 mt-0.5 rounded accent-emerald-600 shrink-0 disabled:opacity-50"
                />
                <span>
                  <span className={checked ? 'line-through text-slate-500' : ''}>{item.label}</span>
                  {item.tip && <span className="block text-slate-400 mt-1">{item.tip}</span>}
                </span>
              </label>
            )
          })}
        </div>
      )}
    </motion.div>
  )
}

export default function CleaningPage() {
  const recoveryActions = useCleaningRecovery()
  const { userProfile, groupMembers, isAdmin, cleaningTasks, cleaningActivity, cleaningSettings, fines, cleaningRecoveries, cleaningRewards, cleaningRewardReviews } = useApp()
  const {
    tasksByKey, markDone, claimSlot, claimRecurring, addHistoricalCleaning, assignSlot, unassignSlot, undoMissed, disputeMark,
    reopenSlot, submitJustification, voteJustification, toggleChecklistItem, disputeChecks, reportChecks, resolveCheckReview, checkReviews,
    runChecks, updateCleaningSettings, myUpcomingTurns, setMyPreferredDay, moveMyTurn, submitting, error,
  } = useCleaning()

  const [selectedDate, setSelectedDate] = useState(todayStr())
  const [showSettings, setShowSettings] = useState(false)
  const [confetti, setConfetti] = useState(false)
  const [recurringSlot, setRecurringSlot] = useState(null)
  const [justificationSlot, setJustificationSlot] = useState(null)
  const [historicalDate, setHistoricalDate] = useState(null)

  // Las multas antiguas creadas sin su tarea todavía deben poder corregirse desde el calendario.
  const calendarTasksByKey = useMemo(() => {
    const next = { ...tasksByKey }
    fines.filter(fine => fine.status !== 'reversed').forEach(fine => {
      const taskKey = fine.taskKey || taskKeyOf(fine.date, 'day')
      if (next[taskKey]) return
      const prefix = `${fine.date}_`
      next[taskKey] = {
        id: null, virtualFine: true, taskKey, date: fine.date,
        slotId: taskKey.startsWith(prefix) ? taskKey.slice(prefix.length) : 'day',
        zoneId: null, zoneLabel: fine.zoneLabel || 'Limpieza general',
        assignedTo: fine.memberId, status: 'missed', source: 'fine', fineId: fine.id,
      }
    })
    return next
  }, [tasksByKey, fines])

  const checkedRef = useRef(false)
  useEffect(() => {
    if (checkedRef.current || !groupMembers.length || cleaningSettings.scheduleReady === false) return
    checkedRef.current = true
    runChecks()
  }, [groupMembers.length, runChecks, cleaningSettings.scheduleReady])

  const selectedDay = useMemo(() => {
    const centerDate = new Date(`${selectedDate}T00:00:00`)
    return buildCalendarDays(cleaningSettings, groupMembers, calendarTasksByKey, centerDate, 0, 0)[0]
  }, [selectedDate, cleaningSettings, groupMembers, calendarTasksByKey])

  // Un día de margen de gracia no tiene tarea propia (no es día activo) — la
  // tarea real vive en el día original, que sigue pendiente. Sin esto, entrar
  // en un día "naranja" del calendario no mostraba nada que hacer, aunque el
  // margen de gracia diga que todavía se puede. Se buscan hacia atrás, dentro
  // de esa ventana, los slots de días activos que sigan sin resolver.
  const graceOriginSlots = useMemo(() => {
    const graceDays = Math.max(0, Number(cleaningSettings.graceDays) || 0)
    if (!graceDays || slotsForDate(selectedDate, cleaningSettings, groupMembers).length) return []
    const centerDate = new Date(`${selectedDate}T00:00:00`)
    const pastDays = buildCalendarDays(cleaningSettings, groupMembers, calendarTasksByKey, centerDate, graceDays, -1)
    return pastDays.flatMap(day => day.slots.filter(slot => slot.status === 'pending' || slot.status === 'justification_pending'))
  }, [selectedDate, cleaningSettings, groupMembers, calendarTasksByKey])

  const visibleSlots = [...(selectedDay?.slots || []), ...graceOriginSlots]

  const isToday = selectedDate === todayStr()
  const isPast = selectedDate < todayStr()

  async function handleDone(slot) {
    await markDone(slot)
    if (isToday) setConfetti(c => !c)
  }

  async function handleDispute(slot) {
    if (!confirm('¿Poner en duda esta confirmación? Vuelve a quedar pendiente y, si el día ya pasó, puede contar como fallo.')) return
    await disputeMark(slot)
  }

  async function handleReopen(slot) {
    if (!confirm('¿Deshacer esta zona? Vuelve a quedar pendiente y se reinicia el checklist para poder rehacerla.')) return
    await reopenSlot(slot)
  }

  return (
    <div className="space-y-6">
      <Confetti trigger={confetti}/>
      {recurringSlot && <RecurringClaimModal slot={recurringSlot} onSubmit={(start, end) => claimRecurring(recurringSlot, start, end)} onClose={() => setRecurringSlot(null)} submitting={submitting}/>}
      {justificationSlot && <JustificationModal onSubmit={reason => submitJustification(justificationSlot, reason)} onClose={() => setJustificationSlot(null)} submitting={submitting}/>}
      {historicalDate && (
        <HistoricalCleaningModal
          date={historicalDate} settings={cleaningSettings} members={groupMembers}
          userProfile={userProfile} isAdmin={isAdmin} isFuture={historicalDate > todayStr()}
          onSubmit={(slotId, assignedTo, status) => addHistoricalCleaning(historicalDate, slotId, assignedTo, status)}
          onClose={() => setHistoricalDate(null)} submitting={submitting}
        />
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">Limpieza en casa</h2>
        {isAdmin && (
          <button aria-label="Ajustes de limpieza" aria-expanded={showSettings} onClick={() => setShowSettings(s => !s)}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all">
            <SlidersHorizontal size={18}/>
          </button>
        )}
      </div>

      {showSettings && (
        <CleaningSettingsPanel
          settings={cleaningSettings}
          members={groupMembers}
          onSave={updateCleaningSettings}
          onClose={() => setShowSettings(false)}
        />
      )}

      <CleaningCalendar
        settings={cleaningSettings}
        members={groupMembers}
        tasksByKey={calendarTasksByKey}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
      />

      <CleaningMySchedule
        settings={cleaningSettings} myUid={userProfile?.id}
        turns={myUpcomingTurns()} onSetPreferred={setMyPreferredDay} onMoveTurn={moveMyTurn} submitting={submitting}
      />

      <div className="glass rounded-2xl p-5">
        <p className="text-slate-400 text-xs uppercase tracking-wider mb-4">
          {isToday ? 'Hoy' : format(new Date(`${selectedDate}T00:00:00`), "d 'de' MMMM", { locale: es })}
        </p>
        {visibleSlots.length ? (
          <div className="space-y-2">
            {visibleSlots.map(slot => (
              <SlotCard
                key={slot.taskKey || slot.slotId}
                slot={slot}
                selectedDate={selectedDate}
                members={groupMembers}
                isAdmin={isAdmin}
                myUid={userProfile?.id}
                mode={cleaningSettings.mode}
                onDone={handleDone}
                onToggleChecklistItem={toggleChecklistItem}
                onClaim={claimSlot}
                onClaimRecurring={setRecurringSlot}
                onJustify={setJustificationSlot}
                onVoteJustification={voteJustification}
                onAssign={assignSlot}
                onUnassign={unassignSlot}
                onUndo={undoMissed}
                onDispute={handleDispute}
                onDisputeChecks={disputeChecks}
                onReportChecks={reportChecks}
                checkReviews={checkReviews}
                onReopen={handleReopen}
                submitting={submitting}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center text-center py-6 text-slate-500">
            <CalendarOff size={22} className="mb-2"/>
            {!cleaningSettings.startDate ? (
              <>
                <p className="text-sm">Todavía no se ha configurado la limpieza del grupo.</p>
                {isAdmin && (
                  <button onClick={() => setShowSettings(true)}
                    className="mt-3 text-xs bg-blue-600/20 text-blue-400 border border-blue-500/30
                               px-3 py-1.5 rounded-lg hover:bg-blue-600/30 transition-all">
                    Configurar ahora
                  </button>
                )}
                <button onClick={() => setHistoricalDate(selectedDate)}
                  className="mt-3 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-600/10 px-3 py-1.5 text-xs text-emerald-400 transition-all hover:bg-emerald-600/20">
                  <Check size={13}/> {isPast ? 'Añadir limpieza pasada' : 'Añadir día extra'}
                </button>
              </>
            ) : (
              <>
                <p className="text-sm">Este día no toca limpiar.</p>
                <button onClick={() => setHistoricalDate(selectedDate)}
                  className="mt-3 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-600/10 px-3 py-1.5 text-xs text-emerald-400 transition-all hover:bg-emerald-600/20">
                  <Check size={13}/> {isPast ? 'Añadir limpieza pasada' : 'Añadir día extra'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <CleaningRewardsPanel/>
      <CleaningCheckReviews reviews={checkReviews} members={groupMembers} isAdmin={isAdmin} onResolve={resolveCheckReview} submitting={submitting} error={error}/>
      <CleaningRecoveryPanel fines={fines} recoveries={cleaningRecoveries} members={groupMembers} myUid={userProfile?.id}
        isAdmin={isAdmin} onAdminApprove={recoveryActions.approveAsAdmin}
        onSubmit={recoveryActions.submit} onReview={recoveryActions.review} submitting={recoveryActions.submitting} error={recoveryActions.error}/>
      <CleaningFinesLog fines={fines}/>

      <CleaningActivityLog activity={cleaningActivity} members={groupMembers} rewards={cleaningRewards} reviews={cleaningRewardReviews}/>

      <CleaningStats cleaningTasks={cleaningTasks} members={groupMembers} fines={fines}/>
    </div>
  )
}

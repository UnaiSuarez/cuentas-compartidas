import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { db } from '../../config/firebase'
import { formatCurrency as money } from '../../utils/formatters'
import { rewardIsValid } from '../../utils/cleaningRewards'
import { saveRewardSettings, submitExtraTask, reviewExtraTask, disputeExtraTask, resolveExtraDispute, syncStreakRewards } from '../../utils/cleaningRewardActions'
import { todayStr } from '../../utils/calculateCleaningRotation'

const btn = 'min-h-11 rounded-lg bg-slate-700 px-3 py-2 text-sm text-white disabled:opacity-50'
const field = 'mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white'
const names = { pending: 'Pendiente del admin', approved: 'Aprobada', rejected: 'Rechazada', revoked: 'Descuento retirado' }
function Text({ label, value, onChange, number = false, multiline = false }) {
  const props = { className: field, required: true, value, onChange: event => onChange(event.target.value) }
  return <label className="block text-sm text-slate-200">{label}{multiline ? <textarea {...props} rows={3} maxLength={1500}/> : <input {...props} type={number ? 'number' : 'text'} min={number ? '0.01' : undefined} step={number ? '0.01' : undefined}/>}</label>
}

export default function CleaningRewardsPanel() {
  const { groupId, userProfile, isAdmin, groupMembers, cleaningTasks, cleaningSettings, fines,
    cleaningRewards: rewards, cleaningRewardReviews: reviews, cleaningRewardSettings: settings } = useApp()
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [notes, setNotes] = useState({})
  const [newTaskId, setNewTaskId] = useState(null)
  const setNote = (id, value) => setNotes(previous => ({ ...previous, [id]: value }))
  async function act(callback) {
    setBusy(true); setError('')
    try { await callback(); return true } catch (cause) { setError(cause.message); return false }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!isAdmin || !settings.streak.enabled || !groupId) return
    syncStreakRewards(db, groupId, groupMembers, todayStr(), userProfile).catch(cause => setError(cause.message))
  }, [groupId, isAdmin, settings.streak, groupMembers, cleaningTasks, cleaningSettings, userProfile])
  const pending = rewards.filter(item => item.status === 'pending').length + reviews.filter(item => item.status === 'pending').length
  const reason = id => <Text label="Motivo" multiline value={notes[id] || ''} onChange={value => setNote(id, value)}/>
  const updateTask = (id, key, value) => setDraft(previous => ({ ...previous, tasks: previous.tasks.map(task => task.id === id ? { ...task, [key]: value } : task) }))
  const updateStreak = (key, value) => setDraft(previous => ({ ...previous, streak: { ...previous.streak, [key]: value } }))
  return <section className="glass rounded-2xl p-4 sm:p-5" aria-label="Compensar multas"><details>
    <summary className="cursor-pointer min-h-11 py-2 font-semibold text-sm text-white">Compensar multas · {pending} por revisar</summary>
    <p className="text-sm text-slate-300 my-3">Trabajos extra a tu turno obligatorio. Cada realización necesita aprobación del administrador. Solo se descuenta deuda pendiente: el sobrante se pierde, sin crédito para futuras multas. No cambia la racha de incumplimientos.</p>
    {error && <p role="alert" className="text-sm text-red-300 my-3">{error}</p>}
    {!settings.configured && <p className="text-sm text-amber-200 my-3">El administrador debe guardar los ajustes iniciales para activar estas tareas.</p>}
    {isAdmin && <button className={btn} disabled={busy} onClick={() => setDraft(structuredClone(settings))}>Configurar tareas y rachas</button>}
    {draft && <form className="space-y-4 my-4" onSubmit={async event => { event.preventDefault(); if (await act(() => saveRewardSettings(db, groupId, userProfile, draft))) setDraft(null) }}>
      {draft.tasks.map(task => <details open={task.id === newTaskId ? true : undefined} className="border-t border-slate-700 pt-3 space-y-3" key={task.id}>
        <summary className="cursor-pointer text-sm text-white min-h-11">{task.label} · {money(task.amountCents / 100)}</summary>
        <Text label="Nombre" value={task.label} onChange={value => updateTask(task.id, 'label', value)}/>
        <Text label="Qué hay que completar" multiline value={task.description} onChange={value => updateTask(task.id, 'description', value)}/>
        <Text label="Descuento (€)" number value={task.amountCents / 100} onChange={value => updateTask(task.id, 'amountCents', Math.round(Number(value) * 100))}/>
        <label className="flex gap-2 items-center text-sm text-slate-200 min-h-11"><input type="checkbox" checked={task.enabled} onChange={event => updateTask(task.id, 'enabled', event.target.checked)}/>Disponible</label>
      </details>)}
      <button type="button" className={btn} onClick={() => { const id = crypto.randomUUID(); setNewTaskId(id); setDraft(previous => ({ ...previous, tasks: [...previous.tasks, { id, label: 'Nueva tarea', description: '', amountCents: 500, enabled: true }] })) }}>Añadir tarea</button>
      <fieldset className="space-y-3 border-t border-slate-700 pt-3"><legend className="text-sm font-semibold text-white">Bonificación por semanas completas</legend>
        <label className="flex gap-2 items-center text-sm text-slate-200 min-h-11"><input type="checkbox" checked={draft.streak.enabled} onChange={event => updateStreak('enabled', event.target.checked)}/>Activar bonificación</label>
        <Text label="Semanas asignadas consecutivas (1–52)" number value={draft.streak.weeks} onChange={value => updateStreak('weeks', Number(value))}/>
        <Text label="Descuento por racha (€)" number value={draft.streak.amountCents / 100} onChange={value => updateStreak('amountCents', Math.round(Number(value) * 100))}/>
        <p className="text-sm text-slate-300">Cuenta semanas cerradas de lunes a domingo con todas tus tareas asignadas hechas. Las semanas sin tareas no suman ni rompen la racha. Un cambio de política empieza a contar desde el próximo lunes; las bonificaciones registradas conservan sus condiciones.</p>
      </fieldset>
      <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy}>Guardar ajustes</button><button type="button" className={btn} disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
    </form>}
    <div className="divide-y divide-slate-700 mt-4">{settings.tasks.filter(task => task.enabled).map(task => <details key={task.id} className="py-3">
      <summary className="cursor-pointer text-sm text-white min-h-11">{task.label} · hasta {money(task.amountCents / 100)}</summary>
      <p className="text-sm text-slate-200 whitespace-pre-wrap break-words my-3">{task.description}</p>
      <form className="space-y-3" onSubmit={async event => { event.preventDefault(); if (await act(() => submitExtraTask(db, groupId, userProfile, task.id, notes[task.id]))) setNote(task.id, '') }}>
        <Text label="Describe esta realización (qué has hecho y cuándo)" multiline value={notes[task.id] || ''} onChange={value => setNote(task.id, value)}/>
        <p className="text-xs text-slate-300">Declaras haber completado todos los criterios. Debe ser un trabajo nuevo, distinto de los ya presentados y de tu limpieza obligatoria.</p>
        <button className={btn} disabled={busy || !settings.configured || !notes[task.id]?.trim()}>Presentar para aprobación</button>
      </form>
    </details>)}</div>
    <details className="border-t border-slate-700 pt-3 mt-4"><summary className="cursor-pointer min-h-11 text-sm font-semibold text-white">Realizaciones, rachas y revisiones · {rewards.length}</summary>
      {[...rewards].reverse().map(reward => <details key={reward.id} className="py-3 border-t border-slate-700 break-words [overflow-wrap:anywhere]">
        <summary className="cursor-pointer min-h-11 text-sm text-white">{reward.memberName} · {reward.label} · {reward.status === 'approved' && !rewardIsValid(reward, cleaningTasks, fines) ? 'Racha invalidada: descuento retirado' : names[reward.status]} · {money((reward.appliedCents || 0) / 100)}</summary>
        <div className="space-y-3 text-sm text-slate-200 mt-2">
          <p>{reward.description || 'Bonificación por semanas asignadas completas.'}</p><p>{reward.note}</p>
          <p>Valor acordado: {money(reward.amountCents / 100)} · aplicado a multas: {money((reward.appliedCents || 0) / 100)}. El original de las multas se conserva.</p>
          {reward.resolution && <p>{reward.resolution.byName}: {reward.resolution.reason}</p>}
          {reward.revocation && <p>Retirado por {reward.revocation.byName}: {reward.revocation.reason}</p>}
          {isAdmin && reward.status === 'pending' && <form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => reviewExtraTask(db, groupId, userProfile, reward.id, event.nativeEvent.submitter?.value === 'accept', notes[reward.id])) }}>
            {reason(reward.id)}<div className="flex flex-wrap gap-2"><button className={btn} value="accept" disabled={busy}>Aprobar realización</button><button className={btn} value="reject" disabled={busy}>Rechazar realización</button></div>
          </form>}
          {reward.kind === 'extra' && reward.status === 'approved' && <form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => disputeExtraTask(db, groupId, userProfile, reward.id, notes[reward.id])) }}>
            {reason(reward.id)}<button className={btn} disabled={busy}>Poner en duda esta realización</button>
          </form>}
          {reviews.filter(review => review.rewardId === reward.id).map(review => <div key={review.id} className="border-t border-slate-700 pt-3 space-y-3">
            <p>Duda de {review.byName}: {review.reason} · {review.status === 'pending' ? 'Pendiente del admin' : review.status === 'accepted' ? 'Aceptada' : 'Descartada'}</p>
            {review.resolution && <p>{review.resolution.byName}: {review.resolution.reason}</p>}
            {isAdmin && review.status === 'pending' && <form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => resolveExtraDispute(db, groupId, userProfile, review.id, event.nativeEvent.submitter?.value === 'accept', notes[review.id])) }}>
              {reason(review.id)}<div className="flex flex-wrap gap-2"><button className={btn} value="accept" disabled={busy}>Aceptar duda y retirar descuento</button><button className={btn} value="reject" disabled={busy}>Descartar duda</button></div>
            </form>}
          </div>)}
        </div>
      </details>)}
    </details>
  </details></section>
}

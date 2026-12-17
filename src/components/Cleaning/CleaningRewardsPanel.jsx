import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { db } from '../../config/firebase'
import { formatCurrency as money } from '../../utils/formatters'
import { rewardIsValid, rewardTime, streakProgress } from '../../utils/cleaningRewards'
import { activeUniqueFines, fineNetAmount } from '../../utils/cleaningFines'
import { submitExtraTask, reviewExtraTask, disputeExtraTask, resolveExtraDispute, syncStreakRewards, correctCleaningReward } from '../../utils/cleaningRewardActions'
import { RewardText as Text, rewardButton as btn, rewardField } from './CleaningRewardFields'
import { rewardDate } from '../../utils/cleaningRewardDisplay'
import CleaningRewardEditor from './CleaningRewardEditor'
import { todayStr } from '../../utils/calculateCleaningRotation'

const names = { pending: 'Pendiente del admin', approved: 'Aprobada', rejected: 'Rechazada', revoked: 'Descuento retirado' }
export default function CleaningRewardsPanel() {
  const { groupId, userProfile, isAdmin, groupMembers, cleaningTasks, cleaningSettings, fines,
    cleaningRewards: rewards, cleaningRewardReviews: reviews, cleaningRewardSettings: settings } = useApp()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [notes, setNotes] = useState({})
  const [person, setPerson] = useState('all'), [editing, setEditing] = useState(null)
  const setNote = (id, value) => setNotes(previous => ({ ...previous, [id]: value }))
  async function act(callback) {
    setBusy(true); setError('')
    try { await callback(); return true } catch (cause) { setError(cause.message); return false }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!isAdmin || !groupId) return
    syncStreakRewards(db, groupId, groupMembers, todayStr(), userProfile).catch(cause => setError(cause.message))
  }, [groupId, isAdmin, settings.streak, groupMembers, cleaningTasks, cleaningSettings, userProfile])
  const pending = rewards.filter(item => item.status === 'pending').length + reviews.filter(item => item.status === 'pending').length
  const reason = id => <Text label="Motivo" multiline value={notes[id] || ''} onChange={value => setNote(id, value)}/>
  const progress = streakProgress(settings, cleaningSettings, groupMembers, cleaningTasks, todayStr(), fines)
  const people = [...groupMembers, ...rewards.filter(item => !groupMembers.some(member => member.id === item.memberId)).map(item => ({id:item.memberId,name:item.memberName}))].filter((member, index, list) => list.findIndex(item => item.id === member.id) === index)
  return <section className="glass rounded-2xl p-4 sm:p-5" aria-label="Compensar multas"><details>
    <summary className="cursor-pointer min-h-11 py-2 font-semibold text-sm text-white">Compensar multas · {pending} por revisar</summary>
    <p className="text-sm text-slate-300 my-3">Trabajos extra a tu turno obligatorio. Cada realización necesita aprobación del administrador. Solo se descuenta deuda pendiente: el sobrante se pierde, sin crédito para futuras multas. No cambia la racha de incumplimientos.</p>
    {error && <p role="alert" className="text-sm text-red-300 my-3">{error}</p>}
    {!settings.configured && <p className="text-sm text-amber-200 my-3">El administrador debe guardar los ajustes iniciales para activar estas tareas.</p>}
    <p className="text-xs text-slate-300 my-3">Los importes y las reglas se cambian en Ajustes → Tareas extra y bonificaciones por racha, también disponibles en Ajustes de limpieza.</p>
    <div className="divide-y divide-slate-700" aria-label="Rachas y descuentos por persona">
      {people.map(member => {
        const row = progress.find(item => item.memberId === member.id)
        const current = rewards.filter(item => item.memberId === member.id && rewardIsValid(item, cleaningTasks, fines)).reduce((sum, item) => sum + (item.appliedCents || 0), 0)
        const debt = activeUniqueFines(fines).filter(fine => fine.memberId === member.id).reduce((sum, fine) => sum + fineNetAmount(fine), 0)
        return <div key={member.id} className="py-3 text-sm space-y-1">
          <p className="font-semibold text-white">{member.name}</p><p className="text-slate-200">Multas pendientes: {money(debt)} · compensaciones vigentes: {money(current / 100)}</p>
          <p className="text-slate-300">{!settings.streak.enabled ? 'Bonificación por racha desactivada.' : `Racha: ${row?.completed || 0} semanas asignadas completas. Faltan ${row?.remaining || settings.streak.weeks} para la siguiente bonificación de hasta ${money(settings.streak.amountCents / 100)}.`}</p>
          {settings.streak.enabled && <p className="text-xs text-slate-300">Periodo desde {settings.streak.startsOn || 'el próximo lunes'} · las semanas sin tareas son neutras.</p>}
        </div>
      })}
    </div>
    {isAdmin && <button className={btn} disabled={busy} onClick={() => setEditing('new')}>Añadir compensación manual</button>}
    {editing === 'new' && <CleaningRewardEditor members={groupMembers} busy={busy} onCancel={() => setEditing(null)} onSave={(patch, why) => act(() => correctCleaningReward(db, groupId, userProfile, null, patch, why))}/>}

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
      <label className="block text-sm text-slate-200 my-3">Filtrar por persona<select className={rewardField} value={person} onChange={event => setPerson(event.target.value)}><option value="all">Todas las personas</option>{people.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
      {[...rewards].filter(reward => person === 'all' || reward.memberId === person).sort((a,b) => rewardTime(b.createdAt)-rewardTime(a.createdAt)).map(reward => <details key={reward.id} className="py-3 border-t border-slate-700 break-words [overflow-wrap:anywhere]">
        <summary className="cursor-pointer min-h-11 text-sm text-white">{reward.memberName} · {reward.label} · {reward.status === 'approved' && !rewardIsValid(reward, cleaningTasks, fines) ? 'Racha invalidada: descuento retirado' : names[reward.status]} · descuento actual: {money(rewardIsValid(reward,cleaningTasks,fines) ? (reward.appliedCents || 0) / 100 : 0)}</summary>
        <div className="space-y-3 text-sm text-slate-200 mt-2">
          <p>{reward.description || 'Bonificación por semanas asignadas completas.'}</p><p>{reward.note}</p>
          <p>Realización: {rewardDate(reward.completedAt || reward.createdAt)} · presentada: {rewardDate(reward.createdAt)}</p>
          <p>Esta tarea permite descontar hasta {money(reward.amountCents / 100)}. Descuento actual: {money(rewardIsValid(reward,cleaningTasks,fines) ? (reward.appliedCents || 0) / 100 : 0)}.</p>
          {!rewardIsValid(reward,cleaningTasks,fines) && reward.appliedCents > 0 && <p className="text-amber-200">Se habían descontado {money(reward.appliedCents / 100)}. Ese descuento se ha retirado y vuelve a formar parte de las multas pendientes.</p>}
          {reward.resolution && <p>Decisión inicial del {rewardDate(reward.resolution.at)}</p>}
          {reward.revocation && <p>Retirada registrada el {rewardDate(reward.revocation.at)}{reward.status === 'approved' ? ' (anterior al restablecimiento)' : ''}</p>}
          {reward.resolution && <p>{reward.resolution.byName}: {reward.resolution.reason}</p>}
          {reward.revocation && <p>Motivo de aquella retirada · {reward.revocation.byName}: {reward.revocation.reason}</p>}
          {isAdmin && <button className={btn} disabled={busy} onClick={() => setEditing(editing === reward.id ? null : reward.id)}>Corregir / restablecer / retirar</button>}
          {editing === reward.id && <CleaningRewardEditor reward={reward} members={groupMembers} busy={busy} onCancel={() => setEditing(null)} onSave={(patch, why) => act(() => correctCleaningReward(db,groupId,userProfile,reward.id,patch,why))}/>}
          {reward.adminHistory?.length > 0 && <details><summary className="cursor-pointer min-h-11">Historial de correcciones ({reward.adminHistory.length})</summary>{reward.adminHistory.map((entry,index) => <p key={index} className="py-2">{rewardDate(entry.at)} · {entry.byName}: {entry.reason} · {names[entry.after.status]} · descuento {money(entry.after.appliedCents / 100)}</p>)}</details>}
          {isAdmin && reward.kind === 'extra' && reward.status === 'pending' && <form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => reviewExtraTask(db, groupId, userProfile, reward.id, event.nativeEvent.submitter?.value === 'accept', notes[reward.id])) }}>
            {reason(reward.id)}<div className="flex flex-wrap gap-2"><button className={btn} value="accept" disabled={busy}>Aprobar realización</button><button className={btn} value="reject" disabled={busy}>Rechazar realización</button></div>
          </form>}
          {reward.kind === 'extra' && reward.status === 'approved' && <form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => disputeExtraTask(db, groupId, userProfile, reward.id, notes[reward.id])) }}>
            {reason(reward.id)}<button className={btn} disabled={busy}>Poner en duda esta realización</button>
          </form>}
          {reviews.filter(review => review.rewardId === reward.id).map(review => <div key={review.id} className="border-t border-slate-700 pt-3 space-y-3">
            <p>Duda de {review.byName} · {rewardDate(review.at)}: {review.reason} · {review.status === 'pending' ? 'Pendiente del admin' : review.status === 'accepted' ? 'Aceptada' : 'Descartada'}</p>
            {review.resolution && <p>{review.resolution.byName}: {review.resolution.reason}</p>}
            {review.resolution && <p>Última decisión: {rewardDate(review.resolution.at)}. Para restablecer el descuento usa «Corregir / restablecer / retirar».</p>}
            {review.reviewHistory?.map((entry,index) => <p key={index} className="text-xs text-slate-300">{rewardDate(entry.at)} · {entry.byName}: {entry.status === 'accepted' ? 'aceptó' : 'descartó'} la duda · {entry.reason}</p>)}
            {isAdmin && <details open={review.status === 'pending' ? true : undefined}><summary className="cursor-pointer min-h-11">{review.status === 'pending' ? 'Resolver duda' : 'Rectificar decisión sobre la duda'}</summary><form className="space-y-3" onSubmit={event => { event.preventDefault(); act(() => resolveExtraDispute(db, groupId, userProfile, review.id, event.nativeEvent.submitter?.value === 'accept', notes[review.id])) }}>
              {reason(review.id)}<div className="flex flex-wrap gap-2"><button className={btn} value="accept" disabled={busy}>Aceptar duda y retirar descuento</button><button className={btn} value="reject" disabled={busy}>Descartar duda</button></div>
            </form></details>}
          </div>)}
        </div>
      </details>)}
    </details>
  </details></section>
}

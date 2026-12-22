import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext'
import { db } from '../../config/firebase'
import { formatCurrency as money } from '../../utils/formatters'
import { rewardIsValid, rewardTime, streakProgress } from '../../utils/cleaningRewards'
import { activeUniqueFines, fineNetAmount } from '../../utils/cleaningFines'
import { submitExtraTask, disputeExtraTask, resolveExtraDispute, syncStreakRewards, correctCleaningReward } from '../../utils/cleaningRewardActions'
import { RewardText as Text, rewardButton as btn, rewardField } from './CleaningRewardFields'
import { rewardList } from '../../utils/cleaningRewardDisplay'
import CleaningRewardEditor from './CleaningRewardEditor'
import CleaningRewardRow from './CleaningRewardRow'
import { deleteRewardPermanently, editRewardAmount } from '../../utils/cleaningRecordAdmin'
import { todayStr } from '../../utils/calculateCleaningRotation'

const views = { pending: 'Pendientes', active: 'Descuentos activos', history: 'Historial', trash: 'Papelera' }
const errorText = cause => cause.code === 'permission-denied' ? 'No se pudo guardar. Comprueba que sigues siendo administrador de esta sala y vuelve a intentarlo.' : cause.code === 'unavailable' ? 'No hay conexión. Vuelve a intentarlo cuando se recupere.' : cause.message
export default function CleaningRewardsPanel() {
  const { groupId, userProfile, isAdmin, groupMembers, cleaningTasks, cleaningSettings, fines,
    cleaningRewards: rewards, cleaningRewardReviews: reviews, cleaningRewardSettings: settings } = useApp()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [notes, setNotes] = useState({}), [person, setPerson] = useState('all')
  const [view, setView] = useState(null), [adding, setAdding] = useState(false)
  const needsStreakSync = settings.streak.enabled || rewards.some(reward => reward.kind === 'streak' && reward.status === 'approved' && !rewardIsValid(reward, cleaningTasks, fines))
  async function act(callback) {
    setBusy(true); setError('')
    try { await callback(); return true } catch (cause) { setError(errorText(cause)); return false }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!isAdmin || !groupId || !needsStreakSync) return
    syncStreakRewards(db, groupId, groupMembers, todayStr(), userProfile).catch(cause => setError(errorText(cause)))
  }, [groupId, isAdmin, settings.streak, groupMembers, cleaningTasks, cleaningSettings, userProfile, needsStreakSync])
  const groupOf = reward => rewardList(reward, reviews, rewardIsValid(reward, cleaningTasks, fines))
  const pending = rewards.filter(item => groupOf(item) === 'pending').length
  const selected = view || (pending ? 'pending' : 'active')
  const progress = streakProgress(settings, cleaningSettings, groupMembers, cleaningTasks, todayStr(), fines)
  const people = [...groupMembers, ...rewards.filter(item => !groupMembers.some(member => member.id === item.memberId)).map(item => ({id:item.memberId,name:item.memberName}))].filter((member, index, list) => list.findIndex(item => item.id === member.id) === index)
  const filtered = rewards.filter(item => person === 'all' || item.memberId === person)
  const visible = filtered.filter(item => groupOf(item) === selected).sort((a,b) => rewardTime(b.createdAt)-rewardTime(a.createdAt))
  return <section className="glass rounded-2xl p-4 sm:p-5" aria-label="Compensar multas"><details>
    <summary className="cursor-pointer min-h-11 py-2 font-semibold text-sm text-white">Compensar multas{pending > 0 ? ` · ${pending} por revisar` : ''}</summary>
    <p className="text-sm text-slate-300 my-3">Haz una tarea extra y pide al admin que la apruebe para reducir tus multas.</p>
    {error && <p role="alert" className="text-sm text-red-300 my-3">{error}</p>}
    {!settings.configured && <p className="text-sm text-amber-200 my-3">El administrador debe activar las tareas en Ajustes.</p>}
    <details className="my-2"><summary className="cursor-pointer min-h-11 py-2 text-sm text-white">Hacer una tarea extra</summary>
      <div className="divide-y divide-slate-700">{settings.tasks.filter(task => task.enabled).map(task => <details key={task.id} className="py-3">
        <summary className="cursor-pointer text-sm text-white min-h-11">{task.label} · hasta {money(task.amountCents / 100)}</summary>
        <p className="text-sm text-slate-200 whitespace-pre-wrap break-words my-3">{task.description}</p>
        <form className="space-y-3" onSubmit={async event => { event.preventDefault(); if (await act(() => submitExtraTask(db, groupId, userProfile, task.id, notes[task.id]))) { setNotes(previous => ({...previous,[task.id]:''})); setView('pending') } }}>
          <Text label="Qué has hecho y cuándo" multiline value={notes[task.id] || ''} onChange={value => setNotes(previous => ({...previous,[task.id]:value}))}/>
          <p className="text-xs text-slate-300">Debe ser un trabajo nuevo, fuera de tu turno obligatorio. Solo se descuentan multas pendientes.</p>
          <button className={btn.replace('bg-slate-700','bg-blue-600')} disabled={busy || !settings.configured || !notes[task.id]?.trim()}>Pedir aprobación</button>
        </form>
      </details>)}</div>
    </details>
    <details className="border-t border-slate-700"><summary className="cursor-pointer min-h-11 py-3 text-sm text-white">Rachas y descuentos por persona</summary>
      <div className="divide-y divide-slate-700">{people.map(member => {
        const row = progress.find(item => item.memberId === member.id)
        const current = rewards.filter(item => item.memberId === member.id && rewardIsValid(item, cleaningTasks, fines)).reduce((sum, item) => sum + (item.appliedCents || 0), 0)
        const debt = activeUniqueFines(fines).filter(fine => fine.memberId === member.id).reduce((sum, fine) => sum + fineNetAmount(fine), 0)
        return <div key={member.id} className="py-3 text-sm space-y-1">
          <p className="font-semibold text-white">{member.name}</p><p className="text-slate-200">Multas: {money(debt)} · descuentos activos: {money(current / 100)}</p>
          <p className="text-slate-300">{!settings.streak.enabled ? 'Bonificación por racha desactivada.' : `${row?.completed || 0} semanas completas · faltan ${row?.remaining || settings.streak.weeks} para recibir hasta ${money(settings.streak.amountCents / 100)}.`}</p>
        </div>
      })}</div>
      {settings.streak.enabled && <p className="text-xs text-slate-300 pb-3">Desde {settings.streak.startsOn || 'el próximo lunes'}. Solo cuentan semanas asignadas y cerradas. Las semanas sin tareas no suman ni rompen la racha.</p>}
    </details>
    <div className="border-t border-slate-700 pt-4 mt-2">
      <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-end gap-3 mb-4">
        <label className="block flex-1 min-w-0 text-sm text-slate-200">Persona<select className={rewardField} value={person} onChange={event => setPerson(event.target.value)}><option value="all">Todas</option>{people.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
        {isAdmin && <button className={btn} disabled={busy} onClick={() => setAdding(!adding)}>{adding ? 'Cancelar alta' : 'Añadir manualmente'}</button>}
      </div>
      {adding && <CleaningRewardEditor members={groupMembers} busy={busy} onCancel={() => setAdding(false)} onSave={(patch, why) => act(() => correctCleaningReward(db, groupId, userProfile, null, patch, why))}/>}
      <div className="flex flex-wrap gap-1 mb-3" role="group" aria-label="Mostrar realizaciones">{Object.entries(views).filter(([id]) => id !== 'trash' || isAdmin).map(([id,label]) => <button key={id} type="button" aria-pressed={selected === id} className={`min-h-11 px-3 py-2 text-sm rounded-lg ${selected === id ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`} onClick={() => setView(id)}>{label} ({filtered.filter(item => groupOf(item) === id).length})</button>)}</div>
      {!visible.length && <p className="py-5 text-sm text-slate-300">{selected === 'pending' ? 'No hay realizaciones ni dudas pendientes.' : selected === 'active' ? 'No hay descuentos activos para esta persona.' : selected === 'trash' ? 'La papelera está vacía.' : 'No hay realizaciones anteriores.'}</p>}
      {visible.map(reward => <CleaningRewardRow key={reward.id} reward={reward} reviews={reviews.filter(review => review.rewardId === reward.id)} valid={rewardIsValid(reward,cleaningTasks,fines)} admin={isAdmin} memberId={userProfile.id} members={groupMembers} busy={busy}
        onCorrect={(patch,why) => act(() => correctCleaningReward(db,groupId,userProfile,reward.id,patch,why))}
        onDispute={why => act(() => disputeExtraTask(db,groupId,userProfile,reward.id,why))}
        onResolve={(id,accept,why) => act(() => resolveExtraDispute(db,groupId,userProfile,id,accept,why))}
        onEditAmount={value => editRewardAmount(db,groupId,userProfile,reward.id,value)}
        onPurge={() => deleteRewardPermanently(db,groupId,userProfile,reward.id)}/>)}
    </div>
  </details></section>
}

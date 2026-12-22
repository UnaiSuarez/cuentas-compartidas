import { useState } from 'react'
import { formatCurrency as money } from '../../utils/formatters'
import { rewardDate, rewardInputDate } from '../../utils/cleaningRewardDisplay'
import { RewardText as Text, rewardButton as btn } from './CleaningRewardFields'
import CleaningRewardEditor from './CleaningRewardEditor'
import CleaningRecordAdminForm from './CleaningRecordAdminForm'

const names = { pending: 'Por aprobar', approved: 'Descuento activo', rejected: 'Rechazada', revoked: 'Sin descuento' }
const actions = {
  approve: { title: 'Aprobar realización', submit: 'Aprobar', status: 'approved' },
  restore: { title: 'Restablecer descuento', submit: 'Restablecer descuento', status: 'approved' },
  reject: { title: 'Rechazar realización', submit: 'Rechazar', status: 'rejected' },
  withdraw: { title: 'Retirar descuento', submit: 'Retirar descuento', status: 'revoked' },
  delete: { title: 'Eliminar realización', submit: 'Eliminar', status: 'revoked', hidden: true },
  recover: { title: 'Recuperar registro', submit: 'Recuperar registro', status: 'revoked' },
}

export default function CleaningRewardRow({ reward, reviews, valid, admin, memberId, members, busy, onCorrect, onDispute, onResolve, onEditAmount, onPurge }) {
  const [mode, setMode] = useState(null), [reason, setReason] = useState(''), [force, setForce] = useState(false)
  const hidden = reward.adminCorrection?.hidden === true
  const pendingReviews = reviews.filter(review => review.status === 'pending')
  const amount = valid ? (reward.appliedCents || 0) : 0
  const action = actions[mode]
  const choose = next => { setMode(next); setReason(''); setForce(false) }
  const correct = async () => {
    const saved = await onCorrect({ memberId: reward.memberId, memberName: reward.memberName, label: reward.label,
      description: reward.description, note: reward.note, amountCents: reward.amountCents,
      date: rewardInputDate(reward.completedAt || reward.createdAt), status: action.status,
      hidden: action.hidden === true, forceValid: force || reward.adminCorrection?.forceValid === true }, reason)
    if (saved) choose(null)
  }
  const button = (label, next, primary = false) => <button type="button" className={`${primary ? btn.replace('bg-slate-700','bg-blue-600') : btn} ${primary ? 'hover:bg-blue-500' : 'hover:bg-slate-600'}`} disabled={busy} onClick={() => choose(next)}>{label}</button>
  return <article className="py-4 border-t border-slate-700 space-y-3 break-words [overflow-wrap:anywhere]" aria-label={`${reward.memberName}: ${reward.label}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><h3 className="font-semibold text-sm text-white">{reward.label}</h3>
        <p className="text-sm text-slate-300">{reward.memberName} · {(reward.completedAt || reward.createdAt)?.toDate?.().toLocaleDateString('es-ES') || rewardInputDate(reward.completedAt || reward.createdAt)}</p>
        <p className={`text-xs mt-1 ${pendingReviews.length ? 'text-amber-200' : 'text-slate-300'}`}>{hidden ? 'En la papelera' : pendingReviews.length ? 'Hay una duda por revisar' : reward.status === 'approved' && !valid ? 'Racha invalidada' : names[reward.status]}</p>
      </div>
      <p className="text-sm shrink-0 text-white tabular-nums">{money(amount / 100)}<span className="block text-xs text-slate-300 text-right">descontados</span></p>
    </div>
    {!mode && <div className="flex flex-wrap gap-2">
      {admin && !hidden && !pendingReviews.length && <>
        {reward.status === 'pending' ? <>{button('Aprobar', 'approve', true)}{button('Rechazar', 'reject')}</> : valid ? button('Retirar descuento', 'withdraw') : button('Restablecer descuento', 'restore')}
      </>}
      {admin && hidden && button('Recuperar registro', 'recover')}
      {admin && !hidden && pendingReviews.length > 0 && button('Revisar duda', `review:${pendingReviews[0].id}`, true)}
      {!hidden && reward.kind === 'extra' && reward.status === 'approved' && !reviews.some(review => review.by === memberId) && button('Poner en duda', 'dispute')}
      {admin && <details className="relative"><summary className="cursor-pointer min-h-11 px-3 py-2 text-sm text-slate-300">Más opciones</summary>
        <div className="flex flex-wrap gap-2 py-2">
          {!hidden && <>{button('Editar datos', 'edit')}{button('Mover a Papelera', 'delete')}</>}
          {button('Editar importe', 'amount')}{button('Borrar definitivamente', 'purge')}
        </div>
      </details>}
    </div>}
    {(mode === 'amount' || mode === 'purge') && <CleaningRecordAdminForm key={mode} mode={mode}
      label={`la compensación de ${reward.memberName}`}
      initialAmount={String(reward.amountCents / 100)} amountLabel="Descuento máximo (€)"
      explanation={mode === 'purge'
        ? `Se borrarán la compensación, sus revisiones y su historial de actividad.${amount > 0 ? ` Se cancelará el descuento de ${money(amount / 100)}.` : ''}`
        : 'El nuevo importe se aplica hasta donde alcance la deuda pendiente. Las entradas anteriores del historial se conservan.'}
      onSave={mode === 'purge' ? onPurge : onEditAmount} onCancel={() => choose(null)}/>}
    {mode === 'edit' && <CleaningRewardEditor reward={reward} members={members} busy={busy} onCancel={() => choose(null)} onSave={onCorrect}/>}
    {action && <form className="space-y-3 border-l-2 border-blue-400 pl-3" onSubmit={event => { event.preventDefault(); correct() }}>
      <p className="font-semibold text-sm text-white">{action.title}</p>
      <p className="text-sm text-slate-200">{mode === 'delete' ? `Se quitará de la lista y se cancelará su descuento de ${money(amount / 100)}. Podrás recuperarla desde Papelera.`
        : mode === 'recover' ? 'Volverá al historial sin aplicar ningún descuento. Después puedes restablecerlo.'
        : action.status === 'approved' ? `Se descontarán hasta ${money(reward.amountCents / 100)} de sus multas pendientes. Nunca se genera saldo a favor.`
        : `No quedará ningún descuento por esta realización.${amount ? ` Sus multas pendientes aumentarán ${money(amount / 100)}.` : ''}`}</p>
      {reward.kind === 'streak' && action.status === 'approved' && <label className="flex gap-2 items-center text-sm text-slate-200 min-h-11"><input type="checkbox" checked={force} onChange={event => setForce(event.target.checked)}/>Confirmo esta bonificación aunque la racha haya cambiado</label>}
      <Text label="Motivo" multiline value={reason} onChange={setReason}/>
      <div className="flex flex-wrap gap-2"><button className={btn.replace('bg-slate-700',mode === 'delete' ? 'bg-red-700' : 'bg-blue-600')} disabled={busy || !reason.trim() || (reward.kind === 'streak' && action.status === 'approved' && !force)}>{busy ? 'Guardando…' : action.submit}</button>{button('Cancelar', null)}</div>
    </form>}
    {mode === 'dispute' && <form className="space-y-3" onSubmit={async event => { event.preventDefault(); if (await onDispute(reason)) choose(null) }}>
      <p className="text-sm text-slate-200">Explica qué no se ha hecho. El admin revisará la duda; el descuento se mantiene mientras tanto.</p>
      <Text label="Motivo de la duda" multiline value={reason} onChange={setReason}/>
      <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy || !reason.trim()}>Enviar duda</button>{button('Cancelar', null)}</div>
    </form>}
    {reviews.filter(review => mode === `review:${review.id}`).map(review => <form key={review.id} className="space-y-3 border-l-2 border-amber-300 pl-3" onSubmit={async event => {
      event.preventDefault(); if (await onResolve(review.id, event.nativeEvent.submitter?.value === 'accept', reason)) choose(null)
    }}>
      <p className="text-sm text-white">Duda de {review.byName}: {review.reason}</p>
      <p className="text-sm text-slate-200">Aceptar cancela el descuento. Descartar conserva el estado actual. Si quieres devolver un descuento ya retirado, usa «Restablecer descuento».</p>
      <Text label="Motivo de la decisión" multiline value={reason} onChange={setReason}/>
      <div className="flex flex-wrap gap-2"><button className={btn} value="accept" disabled={busy || !reason.trim()}>Aceptar duda</button><button className={btn} value="reject" disabled={busy || !reason.trim()}>Descartar duda</button>{button('Cancelar', null)}</div>
    </form>)}
    <details><summary className="cursor-pointer min-h-11 py-2 text-xs text-slate-300">Detalles e historial</summary>
      <div className="space-y-3 text-sm text-slate-300 pb-2">
        <p>{reward.description}</p>{reward.note && <p>{reward.note}</p>}
        <p>Presentada: {rewardDate(reward.createdAt)} · valor: {money(reward.amountCents / 100)}</p>
        {reward.resolution && <p>{rewardDate(reward.resolution.at)} · {reward.resolution.byName}: {reward.resolution.reason}</p>}
        {reward.revocation && <p>{rewardDate(reward.revocation.at)} · {reward.revocation.byName} retiró el descuento: {reward.revocation.reason}</p>}
        {reward.adminHistory?.map((entry,index) => <p key={index}>{rewardDate(entry.at)} · {entry.byName}: {entry.reason} · {entry.hidden ? 'Eliminada' : names[entry.after.status]} · {money(entry.after.appliedCents / 100)}</p>)}
        {reviews.map(review => <div key={review.id} className="space-y-2">
          <p>{rewardDate(review.at)} · Duda de {review.byName}: {review.reason} · {review.status === 'pending' ? 'Pendiente' : review.status === 'accepted' ? 'Aceptada' : 'Descartada'}</p>
          {review.resolution && <p>{rewardDate(review.resolution.at)} · {review.resolution.byName}: {review.resolution.reason}</p>}
          {review.reviewHistory?.slice(0,-1).map((entry,index) => <p key={index}>{rewardDate(entry.at)} · {entry.byName}: {entry.reason}</p>)}
          {admin && !hidden && button(review.status === 'pending' ? 'Revisar esta duda' : 'Cambiar decisión', `review:${review.id}`)}
        </div>)}
      </div>
    </details>
  </article>
}

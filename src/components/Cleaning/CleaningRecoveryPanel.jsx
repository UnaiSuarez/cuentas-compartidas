import { useState, useEffect } from 'react'
import { Check, ThumbsUp, ThumbsDown, Clock } from 'lucide-react'
import { formatCurrency, formatDate } from '../../utils/formatters'
import { activeUniqueFines, fineNetAmount } from '../../utils/cleaningFines'
import { recoveryBasis, timestampMillis } from '../../utils/cleaningRecovery'

export default function CleaningRecoveryPanel({ fines, recoveries, members, myUid, isAdmin, onSubmit, onReview, onAdminApprove, submitting, error }) {
  const [confirmed, setConfirmed] = useState({})
  const [reasons, setReasons] = useState({})
  const [adminReasons, setAdminReasons] = useState({})
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const groups = new Map()
  activeUniqueFines(fines).forEach(fine => {
    if (!fine.turnKey || !fine.recoveryPolicy?.enabled) return
    groups.set(fine.turnKey, [...(groups.get(fine.turnKey) || []), fine])
  })
  const candidates = [...groups.values()].map(recoveryBasis).filter(Boolean)
  const candidateKeys = new Set(candidates.map(candidate => candidate.turnKey))
  const rows = [...candidates, ...recoveries.filter(recovery => !candidateKeys.has(recovery.turnKey))]
    .sort((a, b) => b.date.localeCompare(a.date))
  if (!rows.length) return null
  const activeCount = rows.filter(row => {
    const request = recoveries.find(item => item.turnKey === row.turnKey)
    return request ? request.status === 'pending' : now <= (row.deadlineMillis ?? timestampMillis(row.deadlineAt))
  }).length
  const nameOf = id => members.find(member => member.id === id)?.name || 'Miembro que debe revisar'
  return (
    <section className="glass rounded-2xl p-5" aria-label="Recuperación parcial de multas">
      <details key={activeCount ? 'active' : 'history'}>
        <summary className="cursor-pointer py-2 text-sm text-white">
          <span className="font-semibold">Recuperaciones de multas</span>
          <span className="block mt-1 text-slate-300">{activeCount ? `${activeCount} ${activeCount === 1 ? 'activa' : 'activas'}` : 'Sin asuntos activos'} · {rows.length - activeCount} en el historial</span>
        </summary>
        <div className="space-y-4 mt-3">
        <p className="text-sm text-slate-300 mt-1">Completa los mínimos dentro del plazo. Cada turno conserva las condiciones acordadas al multar. La reducción no reinicia la racha.</p>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="divide-y divide-slate-700">
        {rows.map(basis => {
          const recovery = recoveries.find(item => item.turnKey === basis.turnKey)
          const mine = basis.memberId === myUid
          const requiresReview = basis.requiresReview !== false
          const turnFines = activeUniqueFines(fines).filter(fine => basis.fineIds.includes(fine.id))
          const currentTotal = turnFines.reduce((sum, fine) => sum + fineNetAmount(fine), 0)
          const finalTotal = turnFines.reduce((sum, fine) => sum + fineNetAmount({ ...fine,
            approvedRecovery: { discountAmount: (basis.discounts[fine.id] || 0) / 100 } }), 0)
          const hasAdminAdjustment = turnFines.some(fine => fine.adminAdjustment)
          const expired = now > (basis.deadlineMillis ?? timestampMillis(basis.deadlineAt))
          const keys = confirmed[basis.turnKey] || []
          const canVote = recovery?.status === 'pending' && recovery.requiredVoterIds.includes(myUid)
            && !recovery.approvals[myUid] && !recovery.rejections[myUid]
          const waitingFor = recovery?.requiredVoterIds.filter(id => !recovery.approvals[id]) || []
          const statusText = recovery?.status === 'approved' ? 'Recuperación aprobada'
            : recovery?.status === 'rejected' ? 'Recuperación rechazada'
              : recovery ? 'Pendiente de revisión' : expired ? 'Plazo de recuperación terminado' : 'Recuperación disponible'
          return (
            <details key={`${basis.turnKey}_${recovery?.status || 'available'}`} className="py-2">
              <summary className="cursor-pointer py-3 text-sm text-white">
                <span className="font-medium">{basis.memberName} · {formatDate(new Date(`${basis.date}T12:00:00`))}</span>
                <span className={`block mt-1 ${recovery?.status === 'approved' ? 'text-emerald-300' : 'text-amber-300'}`}>{statusText} · {formatCurrency(currentTotal)}</span>
              </summary>
              <div className="space-y-3 pb-3">
              <p className="text-xs text-slate-300">{recovery?.status === 'rejected'
                ? `Multa original: ${formatCurrency(basis.originalTotal)}. Descuento solicitado: ${formatCurrency(basis.discountTotal)}, no aplicado. Importe actual: ${formatCurrency(currentTotal)}.`
                : `Multa original: ${formatCurrency(basis.originalTotal)} · reducción ${recovery?.status === 'approved' ? 'aprobada' : 'posible'}: ${formatCurrency(basis.discountTotal)} (${basis.discountPercent} %) · importe final ${recovery?.status === 'approved' ? '' : 'si se aplica'}: ${formatCurrency(finalTotal)}.`}</p>
              {hasAdminAdjustment && <p className="text-sm text-blue-300">El administrador ya ha ajustado este turno: importe actual {formatCurrency(currentTotal)}. Los descuentos no se suman dos veces; se aplica el menor importe resultante. Consulta los motivos en el fondo de multas.</p>}
              {!turnFines.length && <p className="text-sm text-blue-300">Las multas de este turno están anuladas. No se descuenta dinero de tu saldo; la solicitud se conserva como historial.</p>}
              <p className="text-sm text-slate-300">{recovery?.adminResolution ? 'Resuelta mediante validación del administrador, con motivo registrado.' : requiresReview ? 'Requiere aprobación de todos los demás miembros.' : 'Sin revisión: se aplica al declarar los mínimos completados, según lo acordado por el grupo.'}</p>
              <p className="flex items-start gap-2 text-sm text-slate-300"><Clock size={16} className="shrink-0 mt-0.5"/><span>Declarar antes de {new Date(basis.deadlineMillis ?? timestampMillis(basis.deadlineAt)).toLocaleString('es-ES')}.{requiresReview && ' Una solicitud enviada a tiempo se puede revisar después.'}</span></p>
              <ul className="space-y-2">
                {basis.minimumChecks.map(check => (
                  <li key={check.key}>
                    {mine && !recovery && !expired ? (
                      <label className="flex items-start gap-2 text-sm text-slate-200 cursor-pointer">
                        <input type="checkbox" checked={keys.includes(check.key)} disabled={submitting}
                          onChange={event => {
                            const checked = event.target.checked
                            setConfirmed(previous => {
                              const current = previous[basis.turnKey] || []
                              return { ...previous, [basis.turnKey]: checked ? [...new Set([...current, check.key])] : current.filter(key => key !== check.key) }
                            })
                          }}
                          className="mt-1 accent-emerald-500"/>
                        <span>{check.zoneLabel}: {check.label}</span>
                      </label>
                    ) : <p className="text-xs text-slate-300">{check.zoneLabel}: {check.label}</p>}
                  </li>
                ))}
              </ul>
              {mine && !recovery && !expired && currentTotal > 0 && (
                <button type="button" onClick={() => onSubmit(basis.turnKey, keys)} disabled={submitting || keys.length !== basis.minimumChecks.length}
                  className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white hover:bg-emerald-600 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-400">
                  <Check size={16} className="shrink-0"/> {requiresReview ? 'Ya hice los mínimos, solicitar revisión' : 'Ya hice los mínimos, aplicar reducción'}
                </button>
              )}
              {recovery?.status === 'pending' && turnFines.length > 0 && <p className="text-sm text-slate-300">Falta la aprobación de: {waitingFor.map(nameOf).join(', ')}. La recuperación aún no aplica ningún descuento.</p>}
              {canVote && (
                <div className="space-y-2">
                  <p className="text-xs text-slate-200">Comprueba que los mínimos se han hecho antes de aprobar.</p>
                  <label className="block text-xs text-slate-300" htmlFor={`recovery-reason-${basis.turnKey}`}>Motivo si lo rebates</label>
                  <textarea id={`recovery-reason-${basis.turnKey}`} maxLength={500} rows={2} value={reasons[basis.turnKey] || ''}
                    onChange={event => setReasons(previous => ({ ...previous, [basis.turnKey]: event.target.value }))}
                    className="w-full rounded-lg bg-slate-800 border border-slate-600 p-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"/>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onReview(recovery, true)} disabled={submitting}
                      className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm text-white hover:bg-emerald-600 disabled:opacity-50"><ThumbsUp size={14}/> Confirmo que se ha hecho</button>
                    <button type="button" onClick={() => onReview(recovery, false, reasons[basis.turnKey])} disabled={submitting || !reasons[basis.turnKey]?.trim()}
                      className="flex items-center gap-2 rounded-lg bg-red-800 px-3 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"><ThumbsDown size={14}/> No se ha hecho, rebatir</button>
                  </div>
                </div>
              )}
              {isAdmin && recovery?.status === 'pending' && (
                <div className="space-y-3 border-t border-slate-700 pt-3">
                  <p className="text-sm text-slate-200">Como administrador puedes validar esta solicitud ahora, incluidas las tuyas. Se aplica el descuento previsto sin esperar los votos restantes y queda registrado quién la validó.</p>
                  <label className="block text-sm text-slate-300" htmlFor={`admin-recovery-${basis.turnKey}`}>Motivo de la validación del administrador</label>
                  <textarea id={`admin-recovery-${basis.turnKey}`} maxLength={500} rows={2} value={adminReasons[basis.turnKey] || ''}
                    onChange={event => setAdminReasons(previous => ({ ...previous, [basis.turnKey]: event.target.value }))}
                    className="w-full rounded-lg border border-slate-600 bg-slate-800 p-3 text-white"/>
                  <button type="button" onClick={() => onAdminApprove(recovery, adminReasons[basis.turnKey])}
                    disabled={submitting || !adminReasons[basis.turnKey]?.trim()}
                    className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">Validar como administrador</button>
                </div>
              )}
              {recovery?.status === 'rejected' && (
                <div className="text-xs text-red-300">{Object.entries(recovery.rejections).map(([id, reason]) => <p key={id}>{nameOf(id)}: {reason}</p>)}<p>Se mantiene la multa original completa. No se puede solicitar otra recuperación para este turno.</p></div>
              )}
              {recovery?.status === 'approved' && <div className="space-y-2 text-sm text-emerald-300"><p>{recovery.adminResolution ? `Validada por ${recovery.adminResolution.byName} como administrador.` : requiresReview ? 'Aprobada por los demás.' : 'Aplicada sin revisión según las condiciones del turno.'} Original {formatCurrency(recovery.originalTotal)} · descuento de recuperación {formatCurrency(recovery.discountTotal)} · importe actual tras ajustes o anulaciones {formatCurrency(currentTotal)}. El incumplimiento se conserva en la racha.</p>
                {recovery.adminResolution && <p>Motivo: {recovery.adminResolution.reason} · {new Date(timestampMillis(recovery.adminResolution.at)).toLocaleString('es-ES')}</p>}</div>}
              </div>
            </details>
          )
        })}
      </div>
        </div>
      </details>
    </section>
  )
}

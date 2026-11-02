import { useState } from 'react'
import { Flame, CheckCircle2, XCircle, Landmark, ChevronDown, ChevronUp } from 'lucide-react'
import { getAvatarByKey } from '../../assets/avatars'
import { computeCleaningStats } from '../../utils/calculateCleaningRotation'
import { activeUniqueFines, fineNetAmount } from '../../utils/cleaningFines'
import { formatCurrency } from '../../utils/formatters'
import CleaningFineDetails from './CleaningFineDetails'

export default function CleaningStats({ cleaningTasks, members, fines = [] }) {
  const stats = computeCleaningStats(cleaningTasks, members)
  const [expandedMember, setExpandedMember] = useState(null)
  const activeFines = activeUniqueFines(fines)

  const finesByMember = {}
  activeFines.forEach(f => {
    finesByMember[f.memberId] = (finesByMember[f.memberId] || 0) + fineNetAmount(f)
  })

  return (
    <div className="glass rounded-2xl p-5">
      <p className="text-slate-400 text-xs uppercase tracking-wider mb-4">Estadísticas</p>
      <p className="text-xs text-slate-300 mb-3">Zonas hechas, no hechas y hechas seguidas. Pulsa una persona para ver de dónde sale cada multa.</p>
      <div className="space-y-2">
        {members.map(m => {
          const s  = stats[m.id] || { done: 0, missed: 0, streak: 0 }
          const fined = finesByMember[m.id] || 0
          const Av = getAvatarByKey(m.avatar)
          const state = s.missed > s.done ? 'dead' : s.streak > 0 ? 'happy' : 'normal'
          const expanded = expandedMember === m.id
          const memberFines = activeFines.filter(fine => fine.memberId === m.id)
          return (
            <div key={m.id} className="rounded-xl bg-slate-800/40">
              <button type="button" aria-expanded={expanded} aria-controls={`member-fines-${m.id}`}
                onClick={() => setExpandedMember(expanded ? null : m.id)}
                className="w-full flex flex-wrap items-center gap-3 p-2.5 text-left rounded-xl hover:bg-slate-700/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              <Av state={state} color={m.color || '#2563eb'} size={36}/>
              <span className="flex-1 text-sm text-white font-medium truncate">{m.name}</span>
              <span title="Zonas hechas" aria-label={`${s.done} zonas hechas`} className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 size={13}/>{s.done}</span>
              <span title="Zonas no hechas" aria-label={`${s.missed} zonas no hechas`} className="flex items-center gap-1 text-xs text-red-400"><XCircle size={13}/>{s.missed}</span>
              <span title="Zonas hechas seguidas" aria-label={`${s.streak} zonas hechas seguidas`} className="flex items-center gap-1 text-xs text-amber-400"><Flame size={13}/>{s.streak}</span>
              {fined > 0 && (
                <span className="flex items-center gap-1 text-xs text-amber-400"><Landmark size={13}/>{formatCurrency(fined)}</span>
              )}
              {expanded ? <ChevronUp size={14} className="text-slate-300"/> : <ChevronDown size={14} className="text-slate-300"/>}
              </button>
              {expanded && (
                <div id={`member-fines-${m.id}`} className="px-3 pb-3 text-sm text-slate-300">
                  {!memberFines.length ? <p>No hay multas activas para {m.name}. No se descuenta dinero por limpieza.</p> : (
                    <>
                      <p className="border-t border-slate-700 pt-3">Se descuentan {formatCurrency(fined)} de su saldo por estas {memberFines.length} multas activas. Los importes registrados no se recalculan al cambiar los ajustes.</p>
                      <ul className="divide-y divide-slate-700 mt-2">
                        {memberFines.map(fine => (
                          <li key={fine.id} className="py-3">
                            <p className="text-white font-medium">{fine.zoneLabel} · {fine.date} · {formatCurrency(fineNetAmount(fine))}</p>
                            <CleaningFineDetails fine={fine}/>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

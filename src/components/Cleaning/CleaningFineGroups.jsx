import { format, isValid } from 'date-fns'
import { es } from 'date-fns/locale'
import { formatCurrency } from '../../utils/formatters'
import { fineNetAmount } from '../../utils/cleaningFines'
import { groupFinesByDate } from '../../utils/cleaningFineGroups'
import CleaningFineDetails from './CleaningFineDetails'
import CleaningFineAdjustment from './CleaningFineAdjustment'

export default function CleaningFineGroups({ fines, allowAdjustments = false }) {
  const days = groupFinesByDate(fines)
  return <div className="divide-y divide-slate-700">
    {days.map(day => {
      const date = new Date(`${day.date}T12:00:00`)
      const label = isValid(date) ? format(date, "d 'de' MMMM 'de' yyyy", { locale: es }) : 'Sin fecha registrada'
      return <details key={day.date} className="py-2">
        <summary className="cursor-pointer rounded-lg py-3 text-sm text-white focus-visible:outline-blue-400">
          <span className="inline-flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 align-middle max-w-full">
            <span className="font-semibold">{label}</span><span className="font-semibold tabular-nums text-amber-300">{formatCurrency(day.total)}</span>
            <span className="w-full text-xs text-slate-300">{day.members.length} {day.members.length === 1 ? 'persona' : 'personas'} · {day.activeCount ? 'Ver multas del día' : 'Todas anuladas'}</span>
          </span>
        </summary>
        <div className="space-y-2 pb-2">
          {day.members.map(member => <details key={member.memberId} className="border-t border-slate-800 pt-1">
            <summary className="cursor-pointer py-3 text-sm text-slate-200 break-words">{member.memberName} · <span className="tabular-nums font-medium text-amber-300">{formatCurrency(member.total)}</span>
              <span className="block mt-1 text-xs text-slate-400">{member.fines.length} {member.fines.length === 1 ? 'registro de zona' : 'registros de zonas'} · desplegar detalle</span></summary>
            <ul className="divide-y divide-slate-800">
              {member.fines.map(fine => <li key={fine.id} className="py-3 space-y-2">
                <p className="flex flex-wrap justify-between gap-2 text-sm text-white"><span>{fine.zoneLabel || 'Limpieza'}{fine.status === 'reversed' ? ' · anulada' : ''}</span><span className="tabular-nums">{formatCurrency(fine.status === 'reversed' ? 0 : fineNetAmount(fine))}</span></p>
                <CleaningFineDetails fine={fine}/>
                {fine.status === 'reversed' && <p className="text-xs text-slate-400">Anulada por {fine.reversedByName || 'corrección registrada'}. El importe original se conserva en el historial.</p>}
                {allowAdjustments && <CleaningFineAdjustment fine={fine}/>}
              </li>)}
            </ul>
          </details>)}
        </div>
      </details>
    })}
  </div>
}

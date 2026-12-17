import { formatCurrency } from '../../utils/formatters'
import { fineNetAmount } from '../../utils/cleaningFines'

export default function CleaningFineDetails({ fine }) {
  return (
    <div className="text-sm text-slate-300 mt-1 space-y-2 break-words">
      {fine.policyVersion !== 2 ? <p>Multa del sistema anterior: {formatCurrency(fine.amount)} por la tarea no completada. Conserva el importe original; no tiene desglose por check.</p> : <>
      <p>{fine.pendingCount} de {fine.totalChecks} checks pendientes × {formatCurrency(fine.unitAmount)} = {formatCurrency(fine.amount)}</p>
      <p>Incumplimiento {fine.offenseNumber} de la racha personal · {fine.escalationMode === 'add'
        ? `+${formatCurrency(fine.escalationValue)} por check cada vez`
        : fine.escalationMode === 'multiply' ? `×${fine.escalationValue} cada vez` : 'precio fijo'}</p>
      <p className="break-words">Checks sin completar: {fine.pendingChecks.map(item => item.label).join(', ')}.</p>
      <p>Precio inicial al registrar esta multa: {formatCurrency(fine.baseAmount)} por check. Cambiar los ajustes no modifica este cobro.</p>
      </>}
      {fine.rewardEntries?.length > 0 && <div className="border-t border-slate-700 pt-2 space-y-2">
        <p>Original: {formatCurrency(fine.amount)} · pendiente: {formatCurrency(fineNetAmount(fine))}</p>
        {fine.rewardEntries.map(entry => <p key={entry.id}>{entry.label}: {entry.active ? 'descuento' : 'descuento retirado'} {formatCurrency(entry.amountCents / 100)}{entry.resolution?.reason ? ` · ${entry.resolution.reason}` : ''}</p>)}
      </div>}
      {fine.approvedRecovery && (
        <div className="border-t border-slate-700 pt-2 text-emerald-300">
          <p>Multa original: {formatCurrency(fine.amount)}</p>
          <p>Recuperación {fine.approvedRecovery.automatic ? 'sin revisión' : 'aprobada'}: −{formatCurrency(fine.approvedRecovery.discountAmount)} ({fine.approvedRecovery.discountPercent} %)</p>
          {fine.approvedRecovery.adminResolution && <p>Validada por {fine.approvedRecovery.adminResolution.byName} como administrador. Motivo: {fine.approvedRecovery.adminResolution.reason}</p>}
          <p className="font-medium">Importe final: {formatCurrency(fineNetAmount(fine))}</p>
          <p>El turno sigue contando como incumplimiento para la racha.</p>
        </div>
      )}
      {fine.adjustmentHistory?.length > 0 && <div className="border-t border-slate-700 pt-2 space-y-2">
        <p>Multa original: {formatCurrency(fine.amount)} · importe final: {formatCurrency(fine.status === 'reversed' ? 0 : fineNetAmount(fine))}</p>
        {fine.adjustmentHistory.map((entry, index) => <div key={index}>
          <p className="font-medium text-blue-300">{entry.kind === 'waived' ? 'Anulada' : 'Reducida'} por {entry.byName}: {formatCurrency(entry.previousAmountCents / 100)} → {formatCurrency(entry.amountCents / 100)}</p>
          <p>{entry.reason}</p>
          <p className="text-xs text-slate-400">{entry.at?.toDate?.().toLocaleString('es-ES') || (entry.at instanceof Date ? entry.at.toLocaleString('es-ES') : '')}</p>
        </div>)}
        <p>Los ajustes fijan un máximo; no se suman dos veces al descuento de recuperación. La racha se conserva.</p>
      </div>}
    </div>
  )
}

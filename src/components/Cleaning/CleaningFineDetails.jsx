import { formatCurrency } from '../../utils/formatters'
import { fineNetAmount } from '../../utils/cleaningFines'

export default function CleaningFineDetails({ fine }) {
  if (fine.policyVersion !== 2) {
    return <p className="text-xs text-slate-300 mt-1">Multa del sistema anterior: {formatCurrency(fine.amount)} por la tarea no completada. Conserva el importe original; no tiene desglose por check.</p>
  }
  return (
    <div className="text-xs text-slate-300 mt-1 space-y-1">
      <p>{fine.pendingCount} de {fine.totalChecks} checks pendientes × {formatCurrency(fine.unitAmount)} = {formatCurrency(fine.amount)}</p>
      <p>Incumplimiento {fine.offenseNumber} de la racha personal · {fine.escalationMode === 'add'
        ? `+${formatCurrency(fine.escalationValue)} por check cada vez`
        : fine.escalationMode === 'multiply' ? `×${fine.escalationValue} cada vez` : 'precio fijo'}</p>
      <p className="break-words">Checks sin completar: {fine.pendingChecks.map(item => item.label).join(', ')}.</p>
      <p>Precio inicial al registrar esta multa: {formatCurrency(fine.baseAmount)} por check. Cambiar los ajustes no modifica este cobro.</p>
      {fine.approvedRecovery && (
        <div className="border-t border-slate-700 pt-2 text-emerald-300">
          <p>Multa original: {formatCurrency(fine.amount)}</p>
          <p>Recuperación aprobada: −{formatCurrency(fine.approvedRecovery.discountAmount)} ({fine.approvedRecovery.discountPercent} %)</p>
          <p className="font-medium">Importe final: {formatCurrency(fineNetAmount(fine))}</p>
          <p>El turno sigue contando como incumplimiento para la racha.</p>
        </div>
      )}
    </div>
  )
}

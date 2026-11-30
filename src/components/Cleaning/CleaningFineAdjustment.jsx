import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { db } from '../../config/firebase'
import { adjustCleaningFine } from '../../utils/cleaningFineAdjustments'
import { fineNetAmount } from '../../utils/cleaningFines'
import { formatCurrency } from '../../utils/formatters'

export default function CleaningFineAdjustment({ fine }) {
  const { groupId, userProfile, isAdmin } = useApp()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!isAdmin || fine.status === 'reversed' || fineNetAmount(fine) <= 0) return null
  async function save(event) {
    event.preventDefault()
    setSaving(true); setError('')
    try {
      await adjustCleaningFine(db, groupId, fine.id, userProfile, amount, reason)
      setOpen(false); setAmount(''); setReason('')
    } catch (cause) { setError(cause.message) }
    finally { setSaving(false) }
  }
  return (
    <div className="mt-3 border-t border-slate-700 pt-2">
      <button type="button" className="min-h-11 text-sm text-blue-300 underline underline-offset-4" aria-expanded={open}
        onClick={() => setOpen(value => !value)}>Ajustar multa como administrador</button>
      {open && <form onSubmit={save} className="space-y-3 pb-2">
        <p className="text-sm text-slate-300">Importe actual: {formatCurrency(fineNetAmount(fine))}. Introduce el importe final; 0 € anula la multa. El original y el motivo se conservan. La racha no cambia.</p>
        <label className="block text-sm text-slate-200">Nuevo importe final (€)
          <input type="number" inputMode="decimal" min="0" max={fineNetAmount(fine)} step="0.01" required value={amount}
            onChange={event => setAmount(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white"/>
        </label>
        <label className="block text-sm text-slate-200">Motivo del ajuste
          <textarea required maxLength={500} rows={3} value={reason} onChange={event => setReason(event.target.value)}
            placeholder="Por ejemplo: error al registrar un check o excepción acordada por el grupo"
            className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white"/>
        </label>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving || amount === '' || !reason.trim()} className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Guardando…' : Number(amount) === 0 ? 'Anular multa y registrar motivo' : 'Guardar reducción'}</button>
          <button type="button" disabled={saving} onClick={() => setOpen(false)} className="min-h-11 rounded-lg bg-slate-700 px-4 py-2 text-sm text-white">Cancelar</button>
        </div>
      </form>}
    </div>
  )
}

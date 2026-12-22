import { useState } from 'react'
import { rewardButton, rewardField } from './CleaningRewardFields'

export default function CleaningRecordAdminForm({ mode, label, initialAmount, amountLabel, explanation, onSave, onCancel }) {
  const [amount, setAmount] = useState(initialAmount)
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const deleting = mode === 'purge'

  async function submit(event) {
    event.preventDefault()
    if (saving || (deleting && !confirmed)) return
    setSaving(true)
    setError('')
    try {
      await onSave(amount)
      onCancel()
    } catch (cause) {
      setError(cause.code === 'permission-denied' ? 'Esta acción requiere permisos de administrador y las reglas de Firestore actualizadas.' : cause.message)
    } finally {
      setSaving(false)
    }
  }

  return <form onSubmit={submit} className="space-y-3 border-l-2 border-slate-600 pl-3">
    <p className="text-sm font-semibold text-white">{deleting ? 'Borrar definitivamente' : 'Editar importe sin añadir al historial'}</p>
    <p className="text-sm text-slate-200">{explanation}</p>
    {deleting ? <label className="flex min-h-11 items-center gap-2 text-sm text-slate-200">
      <input type="checkbox" required disabled={saving} checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>
      Confirmo el borrado definitivo de {label}.
    </label> : <label className="block text-sm text-slate-200">{amountLabel}
      <input className={rewardField} type="number" inputMode="decimal" min="0" step="0.01" value={amount}
        required disabled={saving} onChange={event => setAmount(event.target.value)}/>
    </label>}
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={rewardButton.replace('bg-slate-700', deleting ? 'bg-red-700' : 'bg-blue-600')}
        disabled={saving || (deleting ? !confirmed : amount === '')}>{saving ? 'Guardando…' : deleting ? 'Borrar definitivamente' : 'Guardar importe'}</button>
      <button type="button" className={rewardButton} disabled={saving} onClick={onCancel}>Cancelar</button>
    </div>
  </form>
}

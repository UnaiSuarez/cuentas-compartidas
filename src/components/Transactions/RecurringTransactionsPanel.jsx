import { useState } from 'react'
import { motion } from 'framer-motion'
import { Plus, X, Save, Check, TrendingUp, TrendingDown, Users, ChevronDown, PauseCircle, PlayCircle } from 'lucide-react'
import { formatCurrency } from '../../utils/formatters'

const TYPES = { EXPENSE: 'expense', INCOME: 'income' }
const PAYMENT_MODES = { COMMON: 'common', INDIVIDUAL: 'individual', EXTERNAL: 'external' }

function newTemplate() {
  return {
    id: `rec_${Date.now()}`, label: '', amount: '', type: TYPES.EXPENSE,
    paymentMode: PAYMENT_MODES.INDIVIDUAL, category: '', paidBy: '', splitAmong: [],
    dayOfMonth: 1, active: true,
  }
}

export default function RecurringTransactionsPanel({ templates, members, categories, userProfile, onSave, onClose }) {
  const [list, setList] = useState(templates.map(t => ({ ...t })))
  const [saving, setSaving] = useState(false)

  function update(i, field, value) {
    setList(prev => prev.map((t, idx) => idx === i ? { ...t, [field]: value } : t))
  }
  function toggleParticipant(i, uid) {
    setList(prev => prev.map((t, idx) => idx !== i ? t : {
      ...t, splitAmong: t.splitAmong.includes(uid) ? t.splitAmong.filter(id => id !== uid) : [...t.splitAmong, uid],
    }))
  }
  function addOne() {
    setList(prev => [...prev, {
      ...newTemplate(),
      createdBy: userProfile?.id || '',
      paidBy: userProfile?.id || '',
      splitAmong: members.map(m => m.id),
    }])
  }
  function removeOne(i) {
    setList(prev => prev.filter((_, idx) => idx !== i))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const cleaned = list
        .filter(t => t.label.trim() && Number(t.amount) > 0)
        .map(t => ({
          ...t,
          label: t.label.trim(),
          amount: Number(t.amount),
          dayOfMonth: Math.min(28, Math.max(1, Number(t.dayOfMonth) || 1)),
          paidBy: t.paymentMode === PAYMENT_MODES.COMMON ? 'common' : t.paidBy,
          splitAmong: t.type === TYPES.INCOME ? [t.paidBy] : t.splitAmong,
          createdAt: t.createdAt || Date.now(),
          createdBy: t.createdBy || userProfile?.id || '',
        }))
      await onSave(cleaned)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
      className="glass rounded-2xl p-5 w-full max-w-lg mx-auto space-y-4"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-white font-semibold text-lg">Gastos e ingresos fijos</h2>
          <p className="text-slate-500 text-xs mt-0.5">Se añaden solos, cada mes, en el día que elijas.</p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors">
          <X size={20}/>
        </button>
      </div>

      <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
        {list.map((t, i) => {
          const isCommon   = t.paymentMode === PAYMENT_MODES.COMMON
          const isIncome   = t.type === TYPES.INCOME
          const isExpense  = t.type === TYPES.EXPENSE
          const isExternal = isExpense && t.paymentMode === PAYMENT_MODES.EXTERNAL

          return (
            <div key={t.id} className={`rounded-xl border p-3 space-y-3 ${t.active ? 'bg-slate-800/40 border-slate-700/40' : 'bg-slate-900/40 border-slate-800/60 opacity-60'}`}>
              <div className="flex items-center gap-2">
                <input type="text" value={t.label} onChange={e => update(i, 'label', e.target.value)}
                  placeholder="Nombre (ej. Alquiler, Netflix...)" maxLength={40}
                  className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                <input type="number" min="0.01" step="0.01" value={t.amount} onChange={e => update(i, 'amount', e.target.value)}
                  placeholder="0,00€"
                  className="w-24 bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-sm text-white text-center focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                <button onClick={() => update(i, 'active', !t.active)} title={t.active ? 'Pausar' : 'Reactivar'}
                  className="p-2 text-slate-400 hover:text-white transition-all">
                  {t.active ? <PauseCircle size={17}/> : <PlayCircle size={17} className="text-emerald-400"/>}
                </button>
                <button onClick={() => removeOne(i)} className="p-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all">
                  <X size={15}/>
                </button>
              </div>

              {/* Tipo */}
              <div className="grid grid-cols-2 rounded-lg overflow-hidden border border-slate-700/60">
                <button type="button" onClick={() => update(i, 'type', TYPES.EXPENSE)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium transition-all
                             ${isExpense ? 'bg-red-500/20 text-red-400' : 'text-slate-400 hover:text-white'}`}>
                  <TrendingDown size={12}/> Gasto
                </button>
                <button type="button" onClick={() => update(i, 'type', TYPES.INCOME)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium transition-all border-l border-slate-700/60
                             ${isIncome ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-400 hover:text-white'}`}>
                  <TrendingUp size={12}/> Ingreso
                </button>
              </div>

              {/* Modo de pago (solo para gastos) */}
              {isExpense && (
                <div className="grid grid-cols-3 rounded-lg overflow-hidden border border-slate-700/60">
                  <button type="button" onClick={() => update(i, 'paymentMode', PAYMENT_MODES.COMMON)}
                    className={`flex items-center justify-center gap-1 py-1.5 text-xs font-medium transition-all
                               ${isCommon ? 'bg-blue-500/20 text-blue-400' : 'text-slate-400 hover:text-white'}`}>
                    <Users size={11}/> Común
                  </button>
                  <button type="button" onClick={() => update(i, 'paymentMode', PAYMENT_MODES.INDIVIDUAL)}
                    className={`py-1.5 text-xs font-medium transition-all border-x border-slate-700/60
                               ${t.paymentMode === PAYMENT_MODES.INDIVIDUAL ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}>
                    Individual
                  </button>
                  <button type="button" onClick={() => update(i, 'paymentMode', PAYMENT_MODES.EXTERNAL)}
                    className={`py-1.5 text-xs font-medium transition-all
                               ${isExternal ? 'bg-orange-500/20 text-orange-400' : 'text-slate-400 hover:text-white'}`}>
                    Externo
                  </button>
                </div>
              )}

              {/* Categoría */}
              <div className="relative">
                <select value={t.category} onChange={e => update(i, 'category', e.target.value)}
                  className="w-full appearance-none bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-blue-500/40">
                  <option value="">Sin categoría</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"/>
              </div>

              {/* Pagado por / aportado por (no en común) */}
              {!isCommon && (
                <div>
                  <p className="text-[11px] text-slate-500 mb-1">{isIncome ? 'Aportado por' : 'Pagado por'}</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {members.map(m => (
                      <button key={m.id} type="button" onClick={() => update(i, 'paidBy', m.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all
                                   ${t.paidBy === m.id ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Dividido entre (no en ingreso) */}
              {!isIncome && (
                <div>
                  <p className="text-[11px] text-slate-500 mb-1">Dividido entre</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {members.map(m => (
                      <button key={m.id} type="button" onClick={() => toggleParticipant(i, m.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all
                                   ${t.splitAmong.includes(m.id) ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800/60 text-slate-500 border border-slate-700/40'}`}>
                        {t.splitAmong.includes(m.id) && <Check size={10} className="inline mr-1"/>}
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Día del mes */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Cada día</span>
                <input type="number" min="1" max="28" value={t.dayOfMonth} onChange={e => update(i, 'dayOfMonth', e.target.value)}
                  className="w-16 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white text-center focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                <span className="text-xs text-slate-400">del mes</span>
                {t.amount > 0 && <span className="text-xs text-slate-500 ml-auto">{formatCurrency(Number(t.amount))}/mes</span>}
              </div>
            </div>
          )
        })}

        <button onClick={addOne}
          className="w-full py-2.5 rounded-lg border border-dashed border-slate-600 text-slate-400
                     hover:border-blue-500/40 hover:text-blue-400 text-sm flex items-center justify-center gap-1.5 transition-all">
          <Plus size={14}/> Añadir recurrente
        </button>
      </div>

      <div className="flex gap-2 pt-1">
        <button onClick={handleSave} disabled={saving}
          className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white py-2.5 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2">
          {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> : <><Save size={14}/> Guardar</>}
        </button>
        <button onClick={onClose} className="px-4 bg-slate-700 hover:bg-slate-600 text-slate-300 py-2.5 rounded-xl text-sm transition-all">
          Cancelar
        </button>
      </div>
    </motion.div>
  )
}

import { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Landmark, ChevronDown, ChevronUp } from 'lucide-react'
import { formatCurrency } from '../../utils/formatters'
import { activeUniqueFines, fineNetAmount } from '../../utils/cleaningFines'
import CleaningFineGroups from './CleaningFineGroups'
import { groupFinesByDate } from '../../utils/cleaningFineGroups'

/**
 * Fondo de multas: totalmente aparte del saldo colectivo/transacciones.
 * Ese dinero no es de nadie — solo se resta a quien falla. Aquí se ve el
 * total y, al hacer click, el registro completo (incluidas las revertidas,
 * para que quede constancia de todo y nadie pueda hacer trampas).
 */
export default function CleaningFinesLog({ fines }) {
  const [open, setOpen] = useState(false)

  const activeFines = useMemo(() => activeUniqueFines(fines), [fines])
  const total = useMemo(() => activeFines.reduce((s, f) => s + fineNetAmount(f), 0), [activeFines])
  const activeDays = useMemo(() => groupFinesByDate(activeFines).length, [activeFines])

  if (!fines.length) return null

  return (
    <div className="glass rounded-2xl p-5">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex flex-wrap gap-3 items-center justify-between min-h-11">
        <div className="flex items-center gap-2">
          <Landmark size={16} className="text-amber-400"/>
          <div className="text-left">
            <p className="text-white text-sm font-semibold">Fondo de multas</p>
            <p className="text-slate-400 text-xs">{activeDays} {activeDays === 1 ? 'día con multas' : 'días con multas'} · fondo del grupo</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-amber-400 font-bold tabular-nums">{formatCurrency(total)}</span>
          {open ? <ChevronUp size={16} className="text-slate-400"/> : <ChevronDown size={16} className="text-slate-400"/>}
        </div>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-1.5 mt-4 pt-4 border-t border-slate-800">
              <p className="text-sm text-slate-300 mb-2">Un resumen por día. Despliega la fecha y la persona para ver zonas, checks, descuentos y ajustes.</p>
              <CleaningFineGroups fines={fines} allowAdjustments/>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

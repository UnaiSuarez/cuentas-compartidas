import { useState, useMemo } from 'react'
import { Plus, X, Save, ArrowUp, ArrowDown, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react'
import { getAvatarByKey } from '../../assets/avatars'
import { todayStr, defaultCleaningZones } from '../../utils/calculateCleaningRotation'
import { checklistForZone } from '../../utils/cleaningChecklists'
import { checkPenaltyConfig, checkUnitAmount } from '../../utils/cleaningPenalty'
import { formatCurrency } from '../../utils/formatters'
import { isRecoveryMinimum, recoverySettings, validateRecoverySettings } from '../../utils/cleaningRecovery'
import CleaningRewardSettings from './CleaningRewardSettings'

const WEEKDAYS = [
  { iso: 1, label: 'L' }, { iso: 2, label: 'M' }, { iso: 3, label: 'X' },
  { iso: 4, label: 'J' }, { iso: 5, label: 'V' }, { iso: 6, label: 'S' }, { iso: 7, label: 'D' },
]

export default function CleaningSettingsPanel({ settings, members, onSave, onClose }) {
  const [mode,        setMode]        = useState(settings.mode)
  const [granularity, setGranularity] = useState(settings.granularity)
  const [zones,        setZones]        = useState(settings.zones.map(z => ({
    ...z, checklist: (z.checklist?.length ? z.checklist : checklistForZone(z)).map(item => ({ ...item })),
  })))
  const [expandedZones, setExpandedZones] = useState({})
  const [activeDays,   setActiveDays]   = useState(settings.activeDays || [])
  const [rotationOrder, setRotationOrder] = useState(
    settings.rotationOrder?.length ? [...settings.rotationOrder] : members.map(m => m.id)
  )
  const [penaltyEnabled, setPenaltyEnabled] = useState(settings.penalty?.enabled ?? true)
  const [penaltyFine,    setPenaltyFine]    = useState(settings.penalty?.fine ?? false)
  const [fineAmount,     setFineAmount]     = useState(settings.penalty?.fineAmount ?? 2)
  const [escalationMode, setEscalationMode] = useState(settings.penalty?.escalationMode ?? 'none')
  const [escalationValue, setEscalationValue] = useState(settings.penalty?.escalationValue ?? 1)
  const [saveError, setSaveError] = useState('')
  const [recoveryEnabled, setRecoveryEnabled] = useState(recoverySettings(settings.penalty).enabled)
  const [recoveryDays, setRecoveryDays] = useState(recoverySettings(settings.penalty).extraDays)
  const [recoveryPercent, setRecoveryPercent] = useState(recoverySettings(settings.penalty).discountPercent)
  const [requiresReview, setRequiresReview] = useState(recoverySettings(settings.penalty).requiresReview)
  const [graceDays,      setGraceDays]      = useState(settings.graceDays ?? 0)
  const [saving, setSaving] = useState(false)

  function toggleDay(iso) {
    setActiveDays(prev => prev.includes(iso) ? prev.filter(d => d !== iso) : [...prev, iso].sort())
  }

  // Incluye a cualquier miembro nuevo que se haya unido mientras el orden guardado no lo contemplaba
  const displayOrder = useMemo(() => {
    const known = rotationOrder.filter(uid => members.some(m => m.id === uid))
    const missing = members.filter(m => !known.includes(m.id)).map(m => m.id)
    return [...known, ...missing]
  }, [rotationOrder, members])

  function updateZone(i, field, value) {
    setZones(prev => prev.map((z, idx) => idx === i ? { ...z, [field]: value } : z))
  }
  function addZone() {
    const zone = { id: `zone_${Date.now()}`, label: 'Nueva zona', icon: '🧹' }
    setZones(prev => [...prev, { ...zone, checklist: checklistForZone(zone).map(item => ({ ...item })) }])
  }
  function removeZone(i) {
    if (zones.length <= 1) return
    setZones(prev => prev.filter((_, idx) => idx !== i))
  }
  function toggleZoneExpanded(id) {
    setExpandedZones(prev => ({ ...prev, [id]: !prev[id] }))
  }
  function updateChecklistItem(zi, ii, field, value) {
    setZones(prev => prev.map((z, idx) => idx !== zi ? z : {
      ...z, checklist: z.checklist.map((item, i) => i !== ii ? item : { ...item, [field]: value }),
    }))
  }
  function addChecklistItem(zi) {
    setZones(prev => prev.map((z, idx) => idx !== zi ? z : {
      ...z, checklist: [...z.checklist, { id: `item_${Date.now()}`, label: 'Nuevo paso', tip: '' }],
    }))
  }
  function removeChecklistItem(zi, ii) {
    setZones(prev => prev.map((z, idx) => {
      if (idx !== zi || z.checklist.length <= 1) return z
      return { ...z, checklist: z.checklist.filter((_, i) => i !== ii) }
    }))
  }
  // Trae el checklist recomendado por defecto para esta zona (por su id o su
  // nombre) descartando el actual — útil para zonas configuradas antes de
  // que existiera esta librería, o simplemente para volver al punto de partida.
  function resetChecklistToDefault(zi) {
    if (!confirm('¿Sustituir el checklist actual de esta zona por el recomendado? Se perderán los cambios propios en esta zona.')) return
    setZones(prev => prev.map((z, idx) => idx !== zi ? z : {
      ...z, checklist: checklistForZone({ id: z.id, label: z.label }).map(item => ({ ...item })),
    }))
  }
  // Sustituye TODAS las zonas por las recomendadas para piso compartido
  // (Cocina, Baño, Salón, Pasillo) — para no tener que quitar/añadir/renombrar
  // zona a zona a mano.
  function resetZonesToRecommended() {
    if (!confirm('¿Sustituir todas las zonas actuales por las recomendadas para piso compartido (Cocina, Baño, Salón, Pasillo)? Se perderán las zonas y checklists actuales.')) return
    setZones(defaultCleaningZones().map(z => ({ ...z, checklist: z.checklist.map(item => ({ ...item })) })))
  }
  function moveMember(i, dir) {
    const next = [...displayOrder]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setRotationOrder(next)
  }

  async function handleSave() {
    setSaveError('')
    setSaving(true)
    try {
      const penalty = {
        enabled: penaltyEnabled, fine: penaltyFine,
        fineAmount: Number(fineAmount), escalationMode, escalationValue: Number(escalationValue),
        recovery: { enabled: recoveryEnabled, extraDays: Number(recoveryDays), discountPercent: Number(recoveryPercent), requiresReview },
      }
      checkPenaltyConfig(penalty)
      validateRecoverySettings(penalty)
      if (recoveryEnabled && !zones.some(zone => zone.checklist.some(isRecoveryMinimum))) throw new Error('Elige al menos un check como mínimo de recuperación en las listas de tareas.')
      if (fineAmount === '' || escalationValue === '') throw new Error('Completa el importe y el incremento de la multa.')
      for (let turn = 1; turn <= 3; turn++) checkUnitAmount(penalty, turn)
      // La rotación empieza a contar desde hoy: la primera vez que se
      // configura, y también cada vez que cambian los días activos — si no,
      // cambiar de "martes" a "jueves" dos semanas después resucitaría todos
      // los jueves ya pasados como si siempre hubieran estado programados
      // (con sus fallos y multas retroactivos). El historial ya guardado
      // (tareas con documento) no se toca, sigue viéndose igual.
      const activeDaysChanged = JSON.stringify([...activeDays].sort()) !== JSON.stringify([...(settings.activeDays || [])].sort())
      const startDate = (!settings.startDate || activeDaysChanged) ? todayStr() : settings.startDate

      await onSave({
        mode, granularity, zones, rotationOrder: displayOrder, activeDays, startDate,
        graceDays: Number(graceDays) || 0,
        penalty,
      })
      onClose()
    } catch (error) {
      setSaveError(error.message || 'No se han podido guardar los ajustes.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="glass rounded-2xl p-5 space-y-5">
      <p className="text-slate-400 text-xs uppercase tracking-wider">Ajustes de limpieza</p>

      {/* Modo */}
      <div>
        <label className="text-xs text-slate-400 mb-1.5 block">Modo de asignación</label>
        <div className="flex gap-2">
          <button onClick={() => setMode('auto')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all
                       ${mode === 'auto' ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
            Automático (rotación)
          </button>
          <button onClick={() => setMode('manual')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all
                       ${mode === 'manual' ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
            Manual (apuntarse / asignar)
          </button>
        </div>
      </div>

      {/* Días activos / frecuencia semanal */}
      <div>
        <label className="text-xs text-slate-400 mb-1.5 block">
          ¿Qué días se limpia? ({activeDays.length} {activeDays.length === 1 ? 'vez' : 'veces'} por semana)
        </label>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map(({ iso, label }) => (
            <button key={iso} onClick={() => toggleDay(iso)}
              className={`weekday-toggle min-w-0 py-2 rounded-lg text-sm font-medium transition-all
                         ${activeDays.includes(iso) ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
              {label}
            </button>
          ))}
        </div>
        {activeDays.length === 0 && (
          <p className="text-xs text-slate-500 mt-1.5">Sin días marcados, el calendario no genera ninguna tarea.</p>
        )}
        {settings.startDate && (
          <p className="text-xs text-slate-600 mt-1.5">
            Si cambias los días, la rotación automática empieza a contar de nuevo desde hoy
            (lo ya registrado no se toca).
          </p>
        )}
      </div>

      {/* Granularidad: ya no decide si hay zonas separadas (siempre las hay),
          solo quién limpia cada una */}
      <div>
        <label className="text-xs text-slate-400 mb-1.5 block">¿Rotan las zonas juntas o por separado?</label>
        <div className="flex gap-2">
          <button onClick={() => setGranularity('day')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all
                       ${granularity === 'day' ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
            Una persona limpia todas las zonas
          </button>
          <button onClick={() => setGranularity('task')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all
                       ${granularity === 'task' ? 'bg-blue-600/30 text-blue-300 border border-blue-500/50' : 'bg-slate-800/60 text-slate-400 border border-slate-700/40'}`}>
            Cada zona rota por separado
          </button>
        </div>
        {granularity === 'day' && (
          <p className="text-xs text-slate-600 mt-1.5">
            La misma persona es responsable de todas las zonas ese día, pero cada zona se marca "hecha" por
            separado — con margen de gracia se puede ir limpiando una zona cada día.
          </p>
        )}
      </div>

      {/* Zonas y su checklist de tareas — siempre visibles, ya no solo en modo "task" */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs text-slate-400 block">Zonas y tareas de limpieza</label>
          <button onClick={resetZonesToRecommended} title="Sustituir todas las zonas por las recomendadas para piso compartido"
            className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-400 transition-all">
            <RotateCcw size={11}/> Recomendadas para piso compartido
          </button>
        </div>
        <div className="space-y-2">
          {zones.map((z, i) => {
            const open = !!expandedZones[z.id]
            return (
              <div key={z.id} className="rounded-lg bg-slate-800/40 border border-slate-700/40">
                <div className="grid grid-cols-[48px_minmax(0,1fr)_44px] sm:flex items-center gap-2 p-2">
                  <input type="text" value={z.icon} onChange={e => updateZone(i, 'icon', e.target.value)}
                    maxLength={4} className="w-12 bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-center text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                  <input type="text" value={z.label} onChange={e => updateZone(i, 'label', e.target.value)}
                    maxLength={24} aria-label="Nombre de la zona" className="col-span-2 sm:flex-1 min-w-0 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                  <button onClick={() => toggleZoneExpanded(z.id)} title="Ver/editar checklist"
                    className="p-2 text-slate-400 hover:text-blue-400 hover:bg-slate-700 rounded-lg transition-all">
                    {open ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
                  </button>
                  <button onClick={() => removeZone(i)} disabled={zones.length <= 1}
                    className="p-2 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all disabled:opacity-30">
                    <X size={14}/>
                  </button>
                </div>
                {open && (
                  <div className="px-2 pb-2 space-y-1.5">
                    <button onClick={() => resetChecklistToDefault(i)}
                      className="w-full py-1.5 rounded-lg border border-slate-700 text-slate-400
                                 hover:border-blue-500/40 hover:text-blue-400 text-xs flex items-center justify-center gap-1.5 transition-all">
                      <RotateCcw size={12}/> Usar checklist recomendado para "{z.label}"
                    </button>
                    {z.checklist.map((item, ii) => (
                      <div key={item.id} className="flex items-center gap-1.5">
                        <div className="flex-1 min-w-0 space-y-1">
                          <input type="text" value={item.label} onChange={e => updateChecklistItem(i, ii, 'label', e.target.value)}
                            maxLength={48} placeholder="Tarea (ej. Limpiar el fregadero)"
                            className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                          <input type="text" value={item.tip || ''} onChange={e => updateChecklistItem(i, ii, 'tip', e.target.value)}
                            maxLength={220} placeholder="Consejo: cómo hacerlo y cuándo se considera hecho (opcional)"
                            className="w-full bg-slate-900/60 border border-slate-700/60 rounded-lg px-2 py-1.5 text-xs text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
                          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer py-1">
                            <input type="checkbox" checked={isRecoveryMinimum(item)} onChange={e => updateChecklistItem(i, ii, 'recoveryRequired', e.target.checked)} className="accent-emerald-500"/>
                            Mínimo para recuperar parte de una multa
                          </label>
                        </div>
                        <button onClick={() => removeChecklistItem(i, ii)} disabled={z.checklist.length <= 1}
                          className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all disabled:opacity-30 self-start">
                          <X size={13}/>
                        </button>
                      </div>
                    ))}
                    <button onClick={() => addChecklistItem(i)}
                      className="w-full py-1.5 rounded-lg border border-dashed border-slate-600 text-slate-400
                                 hover:border-blue-500/40 hover:text-blue-400 text-xs flex items-center justify-center gap-1.5 transition-all">
                      <Plus size={12}/> Añadir paso
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          <button onClick={addZone}
            className="w-full py-2 rounded-lg border border-dashed border-slate-600 text-slate-400
                       hover:border-blue-500/40 hover:text-blue-400 text-sm flex items-center justify-center gap-1.5 transition-all">
            <Plus size={14}/> Añadir zona
          </button>
        </div>
      </div>

      {/* Orden de rotación (modo auto) */}
      {mode === 'auto' && (
        <div>
          <label className="text-xs text-slate-400 mb-1.5 block">Orden de rotación</label>
          <div className="space-y-1.5">
            {displayOrder.map((uid, i) => {
              const m = members.find(mm => mm.id === uid)
              if (!m) return null
              const Av = getAvatarByKey(m.avatar)
              return (
                <div key={uid} className="flex items-center gap-2 p-1.5 rounded-lg bg-slate-800/40">
                  <span className="text-xs text-slate-500 w-4 text-center">{i + 1}</span>
                  <Av state="normal" color={m.color || '#2563eb'} size={26}/>
                  <p className="flex-1 text-sm text-white truncate">{m.name}</p>
                  <button onClick={() => moveMember(i, -1)} disabled={i === 0}
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-20"><ArrowUp size={14}/></button>
                  <button onClick={() => moveMember(i, 1)} disabled={i === displayOrder.length - 1}
                    className="p-1 text-slate-400 hover:text-white disabled:opacity-20"><ArrowDown size={14}/></button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Margen de gracia */}
      <div>
        <label className="text-xs text-slate-400 mb-1.5 block">Margen de gracia</label>
        <div className="flex items-center gap-2">
          <input type="number" min="0" max="14" value={graceDays} onChange={e => setGraceDays(e.target.value)}
            className="w-20 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-white text-center focus:outline-none focus:ring-1 focus:ring-blue-500/40"/>
          <span className="text-sm text-slate-400">
            {Number(graceDays) > 0
              ? `días extra para confirmar antes de contar como fallo (ej. tarea del martes, hasta ${Number(graceDays) === 1 ? '1 día' : `${graceDays} días`} después)`
              : 'sin margen: cuenta como fallo el mismo día si no se confirma'}
          </span>
        </div>
      </div>

      {/* Penalización */}
      <div>
        <label className="text-xs text-slate-400 mb-1.5 block">Penalización si alguien no limpia</label>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={penaltyEnabled} onChange={e => setPenaltyEnabled(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-600"/>
            Avisar al grupo y contar el fallo (puntos/racha)
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
            <input type="checkbox" checked={penaltyFine} onChange={e => setPenaltyFine(e.target.checked)} disabled={!penaltyEnabled}
              className="w-4 h-4 rounded accent-blue-600 disabled:opacity-40"/>
            Cobrar por cada check pendiente al terminar el plazo
          </label>
          {penaltyFine && penaltyEnabled && (
            <div className="pl-6 space-y-4 pt-2">
              <div>
                <label htmlFor="cleaning-check-price" className="block text-sm text-slate-300 mb-1.5">Importe inicial por check pendiente (€)</label>
                <input id="cleaning-check-price" type="number" min="0" step="0.01" value={fineAmount} onChange={e => setFineAmount(e.target.value)}
                  className="w-28 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"/>
              </div>
              <div>
                <label htmlFor="cleaning-escalation" className="block text-sm text-slate-300 mb-1.5">Aumento por reincidencia</label>
                <select id="cleaning-escalation" value={escalationMode} onChange={e => {
                  setEscalationMode(e.target.value)
                  setEscalationValue(e.target.value === 'multiply' ? 2 : 1)
                }} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                  <option value="none">Sin aumento</option>
                  <option value="add">Sumar una cantidad</option>
                  <option value="multiply">Multiplicar el importe</option>
                </select>
              </div>
              {escalationMode !== 'none' && (
                <div>
                  <label htmlFor="cleaning-escalation-value" className="block text-sm text-slate-300 mb-1.5">
                    {escalationMode === 'add' ? 'Sumar al precio por check en cada nuevo incumplimiento (€)' : 'Multiplicar el precio por check en cada nuevo incumplimiento por'}
                  </label>
                  <input id="cleaning-escalation-value" type="number" min={escalationMode === 'multiply' ? 1 : 0} step="0.01"
                    value={escalationValue} onChange={e => setEscalationValue(e.target.value)}
                    className="w-28 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"/>
                </div>
              )}
              <PenaltyPreview fineAmount={fineAmount} escalationMode={escalationMode} escalationValue={escalationValue}/>
              <div className="border-t border-slate-700 pt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={recoveryEnabled} onChange={e => setRecoveryEnabled(e.target.checked)} className="accent-emerald-500"/>
                  Permitir recuperar parte de la multa haciendo los mínimos
                </label>
                {recoveryEnabled && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div><label htmlFor="recovery-days" className="block text-xs text-slate-300 mb-1">Días extra desde que se registra la multa</label>
                        <input id="recovery-days" type="number" min="1" max="365" step="1" value={recoveryDays} onChange={e => setRecoveryDays(e.target.value)} className="w-24 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500"/></div>
                      <div><label htmlFor="recovery-percent" className="block text-xs text-slate-300 mb-1">Reducción de la multa (%)</label>
                        <input id="recovery-percent" type="number" min="1" max="99" step="1" value={recoveryPercent} onChange={e => setRecoveryPercent(e.target.value)} className="w-24 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm focus:ring-2 focus:ring-blue-500"/></div>
                    </div>
                    <p className="text-xs text-slate-300">Marca los mínimos en las listas de tareas de arriba. Por defecto se incluyen los pasos de barrer y fregar el suelo. Solo cuentan los que estaban pendientes al multar.</p>
                    <label className="flex items-start gap-3 text-sm text-slate-200 cursor-pointer py-2">
                      <input type="checkbox" checked={requiresReview} onChange={event => setRequiresReview(event.target.checked)} className="mt-1 accent-emerald-500"/>
                      <span>Exigir aprobación de los demás miembros
                        <span className="block text-xs text-slate-400 mt-1">{requiresReview ? 'Todos deben confirmar; una objeción con motivo mantiene la multa completa.' : 'La reducción se aplica al declarar los mínimos completados dentro del plazo. El grupo confía en esa declaración; el administrador puede anular una multa por separado.'}</span>
                      </span>
                    </label>
                    <p className="text-xs text-slate-300">El descuento no reinicia la racha. Si se exige revisión, una solicitud enviada a tiempo se puede revisar después del plazo.</p>
                    <p className="text-xs text-slate-300">Las condiciones se guardan al registrar la multa. Cambiar estos ajustes no altera multas ni recuperaciones anteriores.</p>
                    <p className="text-xs text-slate-300">Acordad las condiciones entre los miembros antes de activarlas. Para resolver una multa anterior, el administrador puede reducirla o anularla con motivo desde el fondo de multas.</p>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                La racha es por persona, entre todas las zonas. Todos sus checks de una fecha forman un turno y usan el mismo precio.
                Completar todo el turno reinicia el precio; un turno justificado no aumenta la racha.
                Las multas ya registradas conservan su importe.
              </p>
            </div>
          )}
        </div>
      </div>

      <CleaningRewardSettings/>
      {saveError && <p role="alert" className="text-sm text-red-300">{saveError}</p>}
      <div className="flex gap-2 pt-1">
        <button onClick={handleSave} disabled={saving}
          className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white py-2.5 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2">
          {saving ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> : <><Save size={14}/> Guardar</>}
        </button>
        <button onClick={onClose}
          className="px-4 bg-slate-700 hover:bg-slate-600 text-slate-300 py-2.5 rounded-xl text-sm transition-all">
          Cancelar
        </button>
      </div>
    </div>
  )
}

function PenaltyPreview({ fineAmount, escalationMode, escalationValue }) {
  let prices
  try {
    if (fineAmount === '' || escalationValue === '') return null
    prices = [1, 2, 3].map(turn => checkUnitAmount({ fineAmount, escalationMode, escalationValue }, turn))
  } catch {
    return <p role="status" className="text-xs text-amber-300">Introduce importes válidos para ver el ejemplo.</p>
  }
  return (
    <div className="border-t border-slate-700 pt-3 text-sm text-slate-300" aria-live="polite">
      <p>Precio por check en tres incumplimientos seguidos:</p>
      <p className="mt-1 font-medium text-white tabular-nums">{prices.map(price => formatCurrency(price)).join(' → ')}</p>
      <p className="text-xs mt-3 mb-2">Ejemplo: tres días de limpieza seguidos para la misma persona, dejando 3 checks pendientes cada día.</p>
      <table className="w-full text-xs text-left tabular-nums">
        <caption className="sr-only">Multas por tres checks pendientes en tres turnos consecutivos</caption>
        <thead><tr className="text-slate-300"><th scope="col" className="py-1">Día</th><th scope="col" className="py-1">Cálculo</th><th scope="col" className="py-1 text-right">Multa</th></tr></thead>
        <tbody>{prices.map((price, i) => (
          <tr key={i} className="border-t border-slate-700"><th scope="row" className="py-2 font-normal">Día {i + 1}</th><td>3 × {formatCurrency(price)}</td><td className="text-right text-white">{formatCurrency(price * 3)}</td></tr>
        ))}</tbody>
        <tfoot><tr className="border-t border-slate-700 font-medium text-white"><th scope="row" colSpan={2} className="pt-2">Total de los tres días</th><td className="pt-2 text-right">{formatCurrency(prices.reduce((sum, price) => sum + price * 3, 0))}</td></tr></tfoot>
      </table>
      <p className="text-xs mt-3">Las multas antiguas y las que ya se hayan registrado conservan su importe. La nueva tarifa solo afecta a multas posteriores; un turno ya empezado a multar conserva su precio en todas sus zonas.</p>
    </div>
  )
}

import { useState } from 'react'
import { format, addDays } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarClock, Undo2 } from 'lucide-react'
import { personalScheduleEnabled, todayStr } from '../../utils/calculateCleaningRotation'

const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

function longDate(key) {
  return format(new Date(`${key}T00:00:00`), "EEEE d 'de' MMMM", { locale: es })
}

/** Días (de lunes a domingo) a los que se puede mover un turno: hoy o después. */
function movableDays(turn, today) {
  const days = []
  for (let i = 0; i < 7; i++) {
    const key = format(addDays(new Date(`${turn.mondayKey}T00:00:00`), i), 'yyyy-MM-dd')
    if (key >= today) days.push(key)
  }
  return days
}

/**
 * "Mi día de limpieza": cada persona elige el día de la semana que le va bien
 * (vale desde la semana que viene) y puede mover solo su próximo turno.
 * Solo existe con reparto automático y un único día de limpieza por semana.
 */
export default function CleaningMySchedule({ settings, myUid, turns, onSetPreferred, onMoveTurn, submitting }) {
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const mine = settings.schedule?.[myUid]
  const lastPreferred = mine?.preferred?.length ? mine.preferred[mine.preferred.length - 1] : null
  const [draft, setDraft] = useState(null)

  if (!myUid || !personalScheduleEnabled(settings) || !settings.scheduleReady) return null

  const groupDay = settings.activeDays[0]
  const current = lastPreferred?.day || 0
  const selected = draft ?? current
  const today = todayStr()
  const nextTurns = turns.filter(turn => turn.date >= today).slice(0, 3)

  async function savePreferred() {
    setError(''); setSaved(false)
    try {
      await onSetPreferred(selected || null)
      setDraft(null)
      setSaved(true)
    } catch (e) { setError(e.message) }
  }

  async function move(turn, date) {
    setError('')
    try { await onMoveTurn(turn, date) } catch (e) { setError(e.message) }
  }

  return (
    <div className="glass rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <CalendarClock size={16} className="text-blue-400"/>
        <p className="text-slate-400 text-xs uppercase tracking-wider">Mi día de limpieza</p>
      </div>

      <div className="space-y-2">
        <label htmlFor="cleaning-my-day" className="block text-xs text-slate-300">
          Día que me va bien cuando me toca limpiar
        </label>
        <div className="flex flex-wrap gap-2">
          <select id="cleaning-my-day" value={selected} disabled={submitting}
            onChange={e => { setDraft(Number(e.target.value)); setSaved(false) }}
            className="flex-1 min-w-40 rounded-lg bg-slate-800/60 border border-slate-700/40 px-3 py-2 text-sm text-white">
            <option value={0}>Como el grupo ({WEEKDAYS[groupDay - 1]})</option>
            {WEEKDAYS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
          </select>
          <button type="button" onClick={savePreferred} disabled={submitting || draft === null || draft === current}
            className="rounded-lg border border-blue-500/30 bg-blue-600/20 px-3 py-2 text-xs text-blue-300 transition-all hover:bg-blue-600/30 disabled:opacity-40">
            Guardar
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Solo cambia tu día, no el orden de la rotación. Se aplica desde el lunes de la semana que viene.
          {saved && <span className="text-emerald-400"> Guardado.</span>}
        </p>
      </div>

      {nextTurns.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-slate-300">Mis próximos turnos</p>
          {nextTurns.map(turn => {
            const moved = turn.moved
            const canMove = turn.date >= today
            return (
              <div key={turn.baseKey} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-800/40 p-3">
                <span className="flex-1 min-w-36 text-sm text-white capitalize">
                  {longDate(turn.date)}
                  {moved && <span className="ml-2 text-[10px] normal-case text-amber-400">cambiado solo esta vez</span>}
                </span>
                {canMove ? (
                  <>
                    <select aria-label={`Mover mi turno del ${longDate(turn.date)}`} value={turn.date} disabled={submitting}
                      onChange={e => move(turn, e.target.value)}
                      className="rounded-lg bg-slate-800/60 border border-slate-700/40 px-2 py-1.5 text-xs text-white capitalize">
                      {movableDays(turn, today).map(key => <option key={key} value={key}>{longDate(key)}</option>)}
                    </select>
                    {moved && turn.usualDate >= today && (
                      <button type="button" onClick={() => move(turn, null)} disabled={submitting}
                        className="flex items-center gap-1 rounded-lg border border-slate-600/50 px-2 py-1.5 text-xs text-slate-300 transition-all hover:bg-slate-700/40 disabled:opacity-40">
                        <Undo2 size={12}/> Día habitual
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-[11px] text-slate-500">Ya ha pasado</span>
                )}
              </div>
            )
          })}
          <p className="text-[11px] text-slate-500">Si un día no puedes, cambia solo ese turno: la semana siguiente vuelve a tu día de siempre.</p>
        </div>
      )}

      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

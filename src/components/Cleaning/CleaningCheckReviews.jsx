import { useState } from 'react'

const labels = { pending: 'Pendiente del admin', accepted: 'Duda aceptada', rejected: 'Duda descartada' }

export default function CleaningCheckReviews({ reviews = [], members = [], isAdmin, onResolve, submitting, error }) {
  const [reasons, setReasons] = useState({})
  const [errors, setErrors] = useState({})
  if (!reviews.length) return null
  const pending = reviews.filter(review => review.status === 'pending').length
  const sorted = [...reviews].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.date.localeCompare(a.date))
  return (
    <section aria-label="Dudas sobre checks" className="glass rounded-2xl p-4 sm:p-5">
      <details key={pending ? 'pending' : 'history'}>
        <summary className="cursor-pointer text-sm font-semibold text-white min-h-11 py-2">
          Dudas sobre checks <span className="font-normal text-slate-300">· {pending ? `${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}` : 'Sin pendientes'} · {reviews.length - pending} en historial</span>
        </summary>
        <p className="text-sm text-slate-300 mt-2 mb-4">Plantear una duda no cambia la tarea ni la multa. El administrador revisa los checks y registra su decisión.</p>
        <div className="divide-y divide-slate-700">
          {sorted.map(review => (
            <details key={`${review.id}_${review.status}`} className="py-3 break-words [overflow-wrap:anywhere]">
              <summary className="cursor-pointer min-h-11 text-sm text-white">
                {review.zoneLabel} · {review.date.split('-').reverse().join('/')} · {labels[review.status]}
              </summary>
              <div className="space-y-3 pt-3 text-sm text-slate-200">
                <p>Planteada por {review.reportedByName}.</p>
                <p>Responsable: {members.find(member => member.id === review.assignedTo)?.name || 'Miembro del grupo'}.</p>
                <ul className="list-disc pl-5 space-y-1">{review.checks.map(check => <li key={check.id}>{check.label}</li>)}</ul>
                <p>Motivo: {review.reason}</p>
                {review.resolution && <p className="text-slate-300">Resolución de {review.resolution.byName}: {review.resolution.reason}</p>}
                {review.status === 'pending' && isAdmin && <form className="space-y-3" onSubmit={async event => {
                  event.preventDefault()
                  const accept = event.nativeEvent.submitter?.value === 'accept'
                  setErrors(previous => ({ ...previous, [review.id]: '' }))
                  try { await onResolve(review.id, accept, reasons[review.id] || '') }
                  catch (cause) { setErrors(previous => ({ ...previous, [review.id]: cause.message })) }
                }}>
                  <p className="text-slate-300">Aceptar deja pendientes solo estos checks. Si venció el plazo, se aplica la penalización correspondiente. Descartar conserva la tarea.</p>
                  <label className="block">Motivo de la resolución
                    <textarea required maxLength={500} rows={2} disabled={submitting} value={reasons[review.id] || ''}
                      onChange={event => setReasons(previous => ({ ...previous, [review.id]: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white"/>
                  </label>
                  {errors[review.id] && <p role="alert" className="text-red-300">{errors[review.id]}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" value="accept" disabled={submitting || !reasons[review.id]?.trim()} className="min-h-11 rounded-lg bg-amber-700 px-4 py-2 text-white disabled:opacity-50">Aceptar duda</button>
                    <button type="submit" value="reject" disabled={submitting || !reasons[review.id]?.trim()} className="min-h-11 rounded-lg bg-slate-700 px-4 py-2 text-white disabled:opacity-50">Descartar duda</button>
                  </div>
                </form>}
              </div>
            </details>
          ))}
        </div>
        {error && <p role="alert" className="text-sm text-red-300 mt-3">{error}</p>}
      </details>
    </section>
  )
}

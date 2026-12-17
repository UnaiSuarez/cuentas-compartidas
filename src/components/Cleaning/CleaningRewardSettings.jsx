import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import { db } from '../../config/firebase'
import { formatCurrency as money } from '../../utils/formatters'
import { saveRewardSettings } from '../../utils/cleaningRewardActions'
import { RewardText as Text, rewardButton as btn } from './CleaningRewardFields'

export default function CleaningRewardSettings() {
 const { groupId,userProfile,isAdmin,cleaningRewardSettings: settings }=useApp()
 const [draft,setDraft]=useState(null), [busy,setBusy]=useState(false), [error,setError]=useState(''), [newTaskId,setNewTaskId]=useState(null)
 async function act(callback){setBusy(true);setError('');try{await callback();return true}catch(cause){setError(cause.message);return false}finally{setBusy(false)}}
   const updateTask = (id, key, value) => setDraft(previous => ({ ...previous, tasks: previous.tasks.map(task => task.id === id ? { ...task, [key]: value } : task) }))
  const updateStreak = (key, value) => setDraft(previous => ({ ...previous, streak: { ...previous.streak, [key]: value } }))

 if(!isAdmin)return null
 return <div className="border-t border-slate-700 pt-4 mt-4" aria-label="Ajustes de compensaciones">
 <h3 className="font-semibold text-white mb-3">Tareas extra y bonificaciones por racha</h3>
 <button type="button" className={btn} onClick={()=>setDraft(structuredClone(settings))}>Editar tareas y rachas</button>
 {error && <p role="alert" className="text-red-300 text-sm mt-3">{error}</p>}
     {draft && <form className="space-y-4 my-4" onSubmit={async event => { event.preventDefault(); if (await act(() => saveRewardSettings(db, groupId, userProfile, draft))) setDraft(null) }}>
      {draft.tasks.map(task => <details open={task.id === newTaskId ? true : undefined} className="border-t border-slate-700 pt-3 space-y-3" key={task.id}>
        <summary className="cursor-pointer text-sm text-white min-h-11">{task.label} · {money(task.amountCents / 100)}</summary>
        <Text label="Nombre" value={task.label} onChange={value => updateTask(task.id, 'label', value)}/>
        <Text label="Qué hay que completar" multiline value={task.description} onChange={value => updateTask(task.id, 'description', value)}/>
        <Text label="Descuento (€)" number value={task.amountCents / 100} onChange={value => updateTask(task.id, 'amountCents', Math.round(Number(value) * 100))}/>
        <label className="flex gap-2 items-center text-sm text-slate-200 min-h-11"><input type="checkbox" checked={task.enabled} onChange={event => updateTask(task.id, 'enabled', event.target.checked)}/>Disponible</label>
      </details>)}
      <button type="button" className={btn} onClick={() => { const id = crypto.randomUUID(); setNewTaskId(id); setDraft(previous => ({ ...previous, tasks: [...previous.tasks, { id, label: 'Nueva tarea', description: '', amountCents: 500, enabled: true }] })) }}>Añadir tarea</button>
      <fieldset className="space-y-3 border-t border-slate-700 pt-3"><legend className="text-sm font-semibold text-white">Bonificación por semanas completas</legend>
        <label className="flex gap-2 items-center text-sm text-slate-200 min-h-11"><input type="checkbox" checked={draft.streak.enabled} onChange={event => updateStreak('enabled', event.target.checked)}/>Activar bonificación</label>
        <Text label="Semanas asignadas consecutivas (1–52)" number value={draft.streak.weeks} onChange={value => updateStreak('weeks', Number(value))}/>
        <Text label="Descuento por racha (€)" number value={draft.streak.amountCents / 100} onChange={value => updateStreak('amountCents', Math.round(Number(value) * 100))}/>
        <p className="text-sm text-slate-300">Cuenta semanas cerradas de lunes a domingo con todas tus tareas asignadas hechas. Las semanas sin tareas no suman ni rompen la racha. Un cambio de política empieza a contar desde el próximo lunes; las bonificaciones registradas conservan sus condiciones.</p>
      </fieldset>
      <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy}>Guardar ajustes</button><button type="button" className={btn} disabled={busy} onClick={() => setDraft(null)}>Cancelar</button></div>
    </form>}
 </div>
}

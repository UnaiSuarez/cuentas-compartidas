import { collection, doc, runTransaction, serverTimestamp, deleteField } from 'firebase/firestore'

export function disputedChecklist(task, fallbackItems, selectedIds, reason) {
  if (task?.status !== 'done') throw new Error('Esta zona ya no está marcada como hecha. Actualiza el calendario.')
  if (!reason?.trim() || reason.trim().length > 500) throw new Error('Indica un motivo de entre 1 y 500 caracteres.')
  const items = task.checklistItems || fallbackItems
  const ids = [...new Set(selectedIds)]
  if (!items?.length || !ids.length || ids.some(id => !items.some(item => item.id === id))) throw new Error('Elige al menos un check válido de esta zona.')
  // En registros antiguos, done puede no tener mapa de checks. Su declaración
  // se conserva para TODOS los pasos no cuestionados, sin multarlos por omisión.
  const checklist = { ...(task.checklist || {}) }
  for (const item of items) checklist[item.id] = { ...(checklist[item.id] || {}), checked: !ids.includes(item.id) }
  return { checklist, checklistItems: items, checks: items.filter(item => ids.includes(item.id)).map(({id,label}) => ({id,label})), reason: reason.trim() }
}

export async function disputeCleaningChecks(db, groupId, taskKey, assignedTo, fallbackItems, selectedIds, reason, actor) {
  const ref = doc(db, 'groups', groupId, 'cleaningTasks', taskKey)
  const activityRef = doc(collection(db, 'groups', groupId, 'cleaningActivity'))
  return runTransaction(db, async tx => {
    const [groupSnap, taskSnap] = await Promise.all([tx.get(doc(db,'groups',groupId)), tx.get(ref)])
    const group = groupSnap.data()
    if (group?.createdBy !== actor.id || !group.memberIds.includes(actor.id)) throw new Error('Solo el administrador puede poner en duda checks realizados.')
    if (!taskSnap.exists() || taskSnap.data().assignedTo !== assignedTo) throw new Error('La asignación ha cambiado. Actualiza el calendario.')
    const task = taskSnap.data()
    const { checklist, checklistItems, checks, reason: explanation } = disputedChecklist(task, fallbackItems, selectedIds, reason)
    tx.update(ref, { status:'pending', checklist, checklistItems, doneBy:deleteField(), doneAt:deleteField(),
      checkDispute:{by:actor.id,byName:actor.name,at:serverTimestamp(),reason:explanation,checks},
    })
    tx.set(activityRef, {type:'checks_disputed',taskKey,date:task.date,zoneLabel:task.zoneLabel || 'Limpieza',assignedTo,
      actorId:actor.id,actorName:actor.name,reason:explanation,checkLabels:checks.map(item=>item.label),createdAt:serverTimestamp()})
    return checks
  })
}

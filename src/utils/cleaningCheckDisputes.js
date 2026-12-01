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

/** Una duda no cambia checks ni multas hasta que la resuelva el administrador. */
export async function reportCleaningChecks(db, groupId, taskKey, assignedTo, fallbackItems, selectedIds, reason, actor) {
  const taskRef = doc(db, 'groups', groupId, 'cleaningTasks', taskKey)
  const reportRef = doc(db, 'groups', groupId, 'cleaningCheckReviews', `${taskKey}_${actor.id}`)
  const activityRef = doc(collection(db, 'groups', groupId, 'cleaningActivity'))
  return runTransaction(db, async tx => {
    const [groupSnap, taskSnap, reportSnap] = await Promise.all([
      tx.get(doc(db, 'groups', groupId)), tx.get(taskRef), tx.get(reportRef),
    ])
    if (!groupSnap.data()?.memberIds?.includes(actor.id)) throw new Error('Debes pertenecer al grupo para plantear una duda.')
    if (reportSnap.exists()) throw new Error('Ya has planteado una duda para esta zona y fecha. Consulta su revisión.')
    if (!taskSnap.exists() || taskSnap.data().assignedTo !== assignedTo) throw new Error('La asignación ha cambiado. Actualiza el calendario.')
    const task = taskSnap.data()
    const { checks, checklistItems, reason: explanation } = disputedChecklist(task, fallbackItems, selectedIds, reason)
    tx.set(reportRef, {
      taskKey, date: task.date, slotId: task.slotId, zoneId: task.zoneId || task.slotId, zoneLabel: task.zoneLabel || 'Limpieza', assignedTo,
      checks, checklistItems, reason: explanation, reportedBy: actor.id, reportedByName: actor.name,
      status: 'pending', taskDoneAt: task.doneAt || null, createdAt: serverTimestamp(),
    })
    tx.set(activityRef, {
      type: 'check_review_submitted', taskKey, date: task.date, zoneLabel: task.zoneLabel || 'Limpieza', assignedTo,
      actorId: actor.id, actorName: actor.name, reason: explanation, checkLabels: checks.map(item => item.label), createdAt: serverTimestamp(),
    })
    return reportRef.id
  })
}

export async function resolveCleaningCheckReview(db, groupId, reportId, actor, accept, reason) {
  if (!reason?.trim() || reason.trim().length > 500) throw new Error('Indica un motivo de resolución de entre 1 y 500 caracteres.')
  const reportRef = doc(db, 'groups', groupId, 'cleaningCheckReviews', reportId)
  const activityRef = doc(collection(db, 'groups', groupId, 'cleaningActivity'))
  return runTransaction(db, async tx => {
    const [groupSnap, reportSnap] = await Promise.all([tx.get(doc(db, 'groups', groupId)), tx.get(reportRef)])
    const group = groupSnap.data()
    if (group?.createdBy !== actor.id || !group.memberIds?.includes(actor.id)) throw new Error('Solo el administrador puede resolver las dudas.')
    if (!reportSnap.exists() || reportSnap.data().status !== 'pending') throw new Error('Esta duda ya está resuelta o no existe.')
    const report = reportSnap.data()
    if (accept) {
      const taskRef = doc(db, 'groups', groupId, 'cleaningTasks', report.taskKey)
      const taskSnap = await tx.get(taskRef)
      const completionTime = value => value?.toMillis?.() ?? value?.getTime?.() ?? value ?? null
      if (!taskSnap.exists() || taskSnap.data().assignedTo !== report.assignedTo || taskSnap.data().status !== 'done'
        || completionTime(taskSnap.data().doneAt) !== completionTime(report.taskDoneAt)) {
        throw new Error('La tarea ha cambiado desde que se planteó la duda. Revísala y descarta la solicitud si ya no procede.')
      }
      const task = taskSnap.data()
      const { checklist, checklistItems, checks } = disputedChecklist(task, report.checklistItems, report.checks.map(item => item.id), reason)
      tx.update(taskRef, {
        status: 'pending', checklist, checklistItems, doneBy: deleteField(), doneAt: deleteField(),
        checkDispute: { by: actor.id, byName: actor.name, at: serverTimestamp(), reason: reason.trim(), checks, reviewId: reportId },
      })
    }
    tx.update(reportRef, {
      status: accept ? 'accepted' : 'rejected',
      resolution: { by: actor.id, byName: actor.name, reason: reason.trim(), at: serverTimestamp() },
    })
    tx.set(activityRef, {
      type: accept ? 'check_review_accepted' : 'check_review_rejected', taskKey: report.taskKey, date: report.date,
      zoneLabel: report.zoneLabel, assignedTo: report.assignedTo, actorId: actor.id, actorName: actor.name,
      reason: reason.trim(), checkLabels: report.checks.map(item => item.label), createdAt: serverTimestamp(),
    })
    return report
  })
}

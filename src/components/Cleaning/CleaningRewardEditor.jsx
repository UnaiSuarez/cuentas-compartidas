import { useState } from 'react'
import { RewardText as Text, rewardButton as btn, rewardField } from './CleaningRewardFields'
import { rewardInputDate } from '../../utils/cleaningRewardDisplay'

export default function CleaningRewardEditor({ reward, members, onSave, onCancel, busy }) {
  const [value, setValue] = useState(() => ({ memberId: reward?.memberId || members[0]?.id || '',
    label: reward?.label || 'Compensación manual', description: reward?.description || '', note: reward?.note || '',
    amountCents: reward?.amountCents || 0, date: rewardInputDate(reward?.completedAt || reward?.createdAt),
    status: reward?.status || 'pending', forceValid: reward?.adminCorrection?.forceValid === true }))
  const [reason, setReason] = useState('')
  const update = (key, next) => setValue(previous => ({ ...previous, [key]: next }))
  return <form className="space-y-3 border-t border-slate-600 mt-3 pt-3" onSubmit={async event => {
    event.preventDefault()
    if (await onSave({ ...value, memberName: members.find(member => member.id === value.memberId)?.name || reward?.memberName }, reason)) onCancel()
  }}>
    <p className="font-semibold text-white">{reward ? 'Corregir compensación' : 'Añadir compensación como admin'}</p>
    <p className="text-sm text-slate-300">Puedes cambiar la persona, fecha, importe, texto o estado. Se conserva la versión anterior y el motivo. Aprobar/restablecer descuenta solo deuda pendiente; retirar devuelve el descuento a las multas.</p>
    <label className="block text-sm text-slate-200">Persona<select required className={rewardField} value={value.memberId} onChange={event => update('memberId', event.target.value)}>{members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
    <Text label="Trabajo o concepto" value={value.label} onChange={next => update('label', next)}/>
    <Text label="Descripción" multiline required={false} value={value.description} onChange={next => update('description', next)}/>
    <Text label="Comentario de la realización" multiline required={false} value={value.note} onChange={next => update('note', next)}/>
    <Text label="Fecha de realización" type="date" value={value.date} onChange={next => update('date', next)}/>
    <Text label="Descuento máximo (€)" number value={value.amountCents / 100} onChange={next => update('amountCents', Math.round(Number(next) * 100))}/>
    <label className="block text-sm text-slate-200">Estado<select required className={rewardField} value={value.status} onChange={event => update('status', event.target.value)}>
      <option value="pending">Pendiente de revisar</option><option value="approved">Aprobada / restablecer descuento</option><option value="rejected">Rechazada</option><option value="revoked">Retirada / anular descuento</option>
    </select></label>
    {reward?.kind === 'streak' && <label className="flex gap-2 min-h-11 items-center text-sm text-slate-200"><input type="checkbox" checked={value.forceValid} onChange={event => update('forceValid', event.target.checked)}/>Validar manualmente esta bonificación aunque la racha haya quedado invalidada</label>}
    <Text label="Motivo obligatorio de la corrección" multiline value={reason} onChange={setReason}/>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy || !reason.trim()}>Guardar corrección</button><button type="button" className={btn} disabled={busy} onClick={onCancel}>Cancelar corrección</button></div>
  </form>
}

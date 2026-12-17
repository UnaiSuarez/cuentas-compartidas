export const rewardButton = 'min-h-11 rounded-lg bg-slate-700 px-3 py-2 text-sm text-white disabled:opacity-50'
export const rewardField = 'mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white'
export function RewardText({ label, value, onChange, number = false, multiline = false, type, required = true }) {
  const props = { className: rewardField, required, value, onChange: event => onChange(event.target.value) }
  return <label className="block text-sm text-slate-200">{label}{multiline ? <textarea {...props} rows={3} maxLength={1500}/> : <input {...props} type={type || (number ? 'number' : 'text')} min={number ? '0' : undefined} step={number ? '0.01' : undefined}/>}</label>
}

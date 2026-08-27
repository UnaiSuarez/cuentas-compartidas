/**
 * Checklists de limpieza por defecto, por zona — con consejos concretos.
 *
 * Cada zona de `cleaningSettings.zones` puede llevar su propio `checklist`
 * (editable libremente por el admin en CleaningSettingsPanel). Cuando una
 * zona no lo tiene todavía (todas las guardadas antes de esta función
 * existiera), `checklistForZone()` resuelve uno por defecto en caliente —
 * sin necesidad de migrar nada en Firestore.
 */

export const CLEANING_CHECKLISTS = {
  kitchen: [
    { id: 'floor',    label: 'Barrer y fregar el suelo', tip: 'Empieza por las esquinas y termina cerca de la puerta.' },
    { id: 'sink',     label: 'Limpiar el fregadero', tip: 'Un poco de bicarbonato quita el olor y las manchas de cal.' },
    { id: 'counters', label: 'Limpiar encimeras', tip: 'Desinfecta después de cocinar, no basta con un paño húmedo.' },
    { id: 'trash',    label: 'Sacar la basura', tip: 'Aprovecha para limpiar por dentro el cubo si huele.' },
  ],
  bathroom: [
    { id: 'toilet', label: 'Limpiar el inodoro', tip: 'Deja el desinfectante actuar unos minutos antes de fregar.' },
    { id: 'sink',   label: 'Limpiar el lavabo y el espejo', tip: 'El espejo queda sin marcas si acabas con papel de periódico.' },
    { id: 'shower', label: 'Limpiar ducha o bañera', tip: 'La cal sale mejor con vinagre blanco caliente.' },
    { id: 'floor',  label: 'Fregar el suelo', tip: 'Ventila unos minutos al terminar para que no huela a humedad.' },
  ],
  living: [
    { id: 'dust',  label: 'Quitar el polvo', tip: 'De arriba a abajo, así no vuelves a ensuciar lo ya limpio.' },
    { id: 'floor', label: 'Barrer/aspirar y fregar', tip: 'Mueve los cojines y mira debajo del sofá.' },
    { id: 'tidy',  label: 'Ordenar', tip: 'Un vistazo rápido a mandos, cargadores y papeles sueltos.' },
  ],
  rooms: [
    { id: 'tidy',  label: 'Ordenar', tip: 'Ropa al armario o al cesto, nada tirado por el suelo.' },
    { id: 'dust',  label: 'Quitar el polvo', tip: 'No te olvides de la mesilla y el marco de las ventanas.' },
    { id: 'floor', label: 'Barrer/aspirar', tip: 'Presta atención a las esquinas y bajo la cama.' },
  ],
  trash: [
    { id: 'out', label: 'Sacar toda la basura y el reciclaje', tip: 'Revisa que no falte ninguna bolsa por cambiar en ningún cubo.' },
  ],
}

export const GENERIC_CHECKLIST = [
  { id: 'surfaces', label: 'Limpiar superficies', tip: 'Un paño húmedo con un poco de desinfectante basta para la mayoría.' },
  { id: 'floor',    label: 'Barrer/fregar el suelo', tip: 'Barre siempre antes de fregar, no al revés.' },
  { id: 'tidy',     label: 'Ordenar y sacar la basura', tip: 'Deja la zona tal y como te gustaría encontrarla.' },
]

const LABEL_HINTS = [
  [/cocina|kitchen/i, 'kitchen'],
  [/ba(ñ|n)o|bathroom/i, 'bathroom'],
  [/sal(o|ó)n|living|comedor/i, 'living'],
  [/habitaci|dormitor|room/i, 'rooms'],
  [/basura|trash|reciclaje/i, 'trash'],
]

/** Checklist efectivo de una zona: el suyo propio si lo tiene, o uno por defecto resuelto por id/nombre. */
export function checklistForZone(zone) {
  if (zone?.checklist?.length) return zone.checklist
  if (zone?.id && CLEANING_CHECKLISTS[zone.id]) return CLEANING_CHECKLISTS[zone.id]
  const hint = LABEL_HINTS.find(([re]) => re.test(zone?.label || ''))
  return hint ? CLEANING_CHECKLISTS[hint[1]] : GENERIC_CHECKLIST
}

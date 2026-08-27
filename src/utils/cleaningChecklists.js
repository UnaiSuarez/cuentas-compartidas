/**
 * Checklists de limpieza por defecto, por zona — pensados para un piso
 * compartido (zonas comunes, no habitaciones privadas). Cada consejo incluye
 * el criterio de "cuándo se puede dar por hecha" esa tarea, no solo cómo
 * hacerla, para que marcar la casilla signifique lo mismo para todo el mundo.
 *
 * Cada zona de `cleaningSettings.zones` puede llevar su propio `checklist`
 * (editable libremente por el admin en CleaningSettingsPanel, con un botón
 * para restablecer el recomendado). Cuando una zona no tiene checklist
 * propio guardado, `checklistForZone()` resuelve uno por defecto en
 * caliente — sin necesidad de migrar nada en Firestore.
 */

export const CLEANING_CHECKLISTS = {
  kitchen: [
    { id: 'dishes',   label: 'Fregar los platos y dejarlos escurriendo',
      tip: 'Incluye ollas y sartenes, no solo lo del día. No se considera hecho si queda algo a medio fregar en el fregadero o el escurridor lleno de un día anterior.' },
    { id: 'counters', label: 'Limpiar encimeras y fogones',
      tip: 'Pasa un desinfectante después de cocinar, un paño húmedo no basta. Se puede marcar cuando no queden restos de comida ni manchas de grasa al tacto.' },
    { id: 'sink',     label: 'Limpiar el fregadero por dentro',
      tip: 'Un poco de bicarbonato o desengrasante y estropajo. Se nota hecho cuando no quedan restos de comida pegados ni olor.' },
    { id: 'floor',    label: 'Barrer y fregar el suelo',
      tip: 'Barre primero, luego friega. Presta atención a las esquinas y debajo de la mesa/sillas. Se puede marcar con el suelo seco y sin manchas visibles.' },
    { id: 'trash',    label: 'Sacar la basura y el reciclaje',
      tip: 'Cambia la bolsa si está llena o huele, aunque no esté del todo llena. Revisa que el cubo de reciclaje tampoco desborde.' },
    { id: 'appliances', label: 'Limpiar por fuera nevera, microondas y horno',
      tip: 'Un paño húmedo por fuera; por dentro del micro si hay salpicaduras de comida. Se considera hecho sin huellas ni manchas visibles.' },
  ],
  bathroom: [
    { id: 'toilet',  label: 'Limpiar el váter por dentro y por fuera',
      tip: 'Desinfectante en el interior (deja actuar unos minutos y cepilla bien bajo el borde) y un paño por fuera y en la tapa. Se puede marcar sin manchas ni olor.' },
    { id: 'sink',    label: 'Limpiar el lavabo y el grifo',
      tip: 'Quita la pasta de dientes seca y la cal del grifo. Se nota hecho cuando el grifo brilla y no hay restos en el lavabo.' },
    { id: 'shower',  label: 'Limpiar ducha/bañera, mampara y desagüe',
      tip: 'La cal sale mejor con vinagre blanco caliente o anticalcárico; repasa juntas y saca los pelos del desagüe. Se puede marcar sin cal visible ni pelos.' },
    { id: 'mirror',  label: 'Limpiar el espejo',
      tip: 'Limpiacristales y papel de periódico o de cocina (sin pelusa). Se ve hecho cuando no queda ninguna mancha ni marca de gotas.' },
    { id: 'floor',   label: 'Fregar el suelo',
      tip: 'Con lejía diluida o un limpiador específico de baño. Se puede marcar con el suelo seco, sin pelos ni manchas.' },
    { id: 'binbath', label: 'Vaciar la papelera del baño',
      tip: 'Se llena rápido aunque no lo parezca — revísala aunque no esté del todo llena.' },
  ],
  living: [
    { id: 'dust',    label: 'Quitar el polvo de muebles y estanterías',
      tip: 'De arriba a abajo, así no ensucias otra vez lo ya limpio. Se nota hecho al pasar el dedo por una superficie y no dejar marca.' },
    { id: 'floor',   label: 'Barrer o aspirar y fregar el suelo',
      tip: 'Mueve cojines y mira debajo del sofá y la mesa. Se puede marcar sin pelusas ni migas visibles.' },
    { id: 'tidy',    label: 'Ordenar (mandos, cargadores, cojines, papeles)',
      tip: 'No es guardar cosas ajenas, es dejar las superficies comunes despejadas.' },
    { id: 'glass',   label: 'Limpiar mesa y superficies de cristal',
      tip: 'Limpiacristales si hay marcas de vasos o dedos. Se ve hecho sin cercos ni huellas.' },
    { id: 'air',     label: 'Ventilar la sala',
      tip: 'Abre las ventanas unos minutos, sobre todo si hay olor a comida o tabaco.' },
  ],
  hallway: [
    { id: 'floor',    label: 'Barrer y fregar el suelo',
      tip: 'Es zona de paso, acumula más suciedad de la que parece. Se puede marcar sin arenilla ni marcas de zapatos.' },
    { id: 'baseboard', label: 'Quitar el polvo de rodapiés y marcos de puertas',
      tip: 'Se acumula polvo que no se ve a simple vista — pasa un paño una vez por semana.' },
    { id: 'entrance', label: 'Ordenar zapatos y abrigos de la entrada',
      tip: 'Que no bloqueen el paso ni se amontonen en el suelo.' },
    { id: 'mirror',   label: 'Limpiar el espejo de la entrada (si hay)',
      tip: 'Igual que el del baño: limpiacristales y papel sin pelusa, sin marcas ni cercos.' },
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
  { id: 'surfaces', label: 'Limpiar superficies', tip: 'Un paño húmedo con un poco de desinfectante basta para la mayoría. Se puede marcar sin polvo ni manchas al tacto.' },
  { id: 'floor',    label: 'Barrer/fregar el suelo', tip: 'Barre siempre antes de fregar, no al revés. Se puede marcar con el suelo seco y sin restos visibles.' },
  { id: 'tidy',     label: 'Ordenar y sacar la basura', tip: 'Deja la zona tal y como te gustaría encontrarla.' },
]

const LABEL_HINTS = [
  [/cocina|kitchen/i, 'kitchen'],
  [/ba(ñ|n)o|bathroom/i, 'bathroom'],
  [/sal(o|ó)n|living|comedor/i, 'living'],
  [/pasillo|entrada|recibidor|hallway|entrance/i, 'hallway'],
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

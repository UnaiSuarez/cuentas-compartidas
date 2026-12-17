# Compensaciones de multas y bonificaciones por racha

## Tareas extra

La sección plegable **Compensar multas** contiene seis tareas iniciales: horno, nevera, ventanas comunes, campana, armarios de cocina y lavavajillas. Incluyen criterios de finalización. El administrador debe guardar los ajustes iniciales para activarlas; puede añadir tareas, cambiar nombre, descripción e importe o desactivarlas.

No hay frecuencia ni exclusividad. Cada realización es un trabajo nuevo, ajeno a la limpieza obligatoria. Una persona no puede presentar dos solicitudes pendientes de la misma tarea; tras resolverse puede presentar otra realización. Cualquier miembro, incluido el administrador, presenta su trabajo. Todas las realizaciones requieren aprobación expresa del administrador con motivo. La aprobación propia del administrador queda identificada como tal.

La solicitud congela los criterios y el importe. Aprobar aplica hasta ese importe a las multas activas únicas de esa persona, empezando por las más antiguas. Las asignaciones a multas se guardan en céntimos. El sobrante se descarta; nunca se acumula saldo a favor ni crédito para multas futuras. Las compensaciones no añaden dinero al fondo ni reinician los incumplimientos.

Cualquier miembro puede plantear una duda con motivo sobre una realización aprobada. La duda pendiente conserva el descuento. El administrador la acepta o descarta con motivo: aceptarla retira el descuento y restituye la deuda correspondiente; descartarla lo conserva. Una duda por persona y realización. El registro original y las resoluciones se conservan y no se pueden reescribir.

## Rachas

Desactivadas inicialmente. Valor propuesto al activarlas: 3 semanas asignadas completas y 5 € por bloque. Semanas e importe son configurables. Activar o cambiar esta política empieza un periodo nuevo desde el lunes siguiente; no genera premios retroactivos ni altera importes ya registrados.

Se cuentan semanas de lunes a domingo ya cerradas. Todas las zonas asignadas deben estar hechas y la semana no puede tener multas activas. Una semana sin asignaciones no suma ni rompe la racha. Una semana incompleta o con multa rompe la racha. Cada bloque configurado genera una bonificación automática, mediante el cron o cuando el administrador abre Limpieza.

La bonificación conserva las tareas, confirmaciones e importe que la originaron. Los bloques posteriores de la misma racha dependen también de las semanas anteriores. Poner en duda un check con resolución que lo deja pendiente, corregir su asignación o multar esa semana invalida las bonificaciones dependientes: el saldo se recalcula inmediatamente en la interfaz y con el mismo motor en el cron. La nueva multa sigue su flujo habitual. Volver a marcar la tarea después no revive la bonificación antigua. Las semanas posteriores pueden generar una nueva racha.

No tener deuda al completar un bloque consume la bonificación sin guardar crédito. Una ejecución tardía tampoco puede aplicarla a multas con fecha posterior a la semana premiada.

## Datos y cálculos

- `cleaningRewardSettings/main`: tareas y política; solo administrador escribe.
- `cleaningRewards`: solicitudes, aprobaciones y bonificaciones, con asignaciones congeladas a multas.
- `cleaningRewardReviews`: dudas y decisiones del administrador con historial de rectificaciones.
- `cleaningRewardControl/main`: revisión para serializar aprobaciones y ajustes, evitando gastar la misma deuda dos veces.

`fine.amount` permanece intacto. `attachCleaningRewards` añade únicamente datos derivados; `fineNetAmount` descuenta compensaciones válidas del resultado de recuperación/ajuste administrativo y limita el neto a cero. Cliente y cron usan el mismo motor. El historial de cada multa muestra original, compensaciones y descuentos retirados. Los ajustes del administrador siguen funcionando sobre el neto; el registro de ajuste fija su máximo antes de las compensaciones adicionales.

## Verificación local — 16 de diciembre de 2026

62 pruebas unitarias/de acciones y del cron aprobadas; prueba optativa adicional de reglas aprobada en `demo-cuentas-mobile`, emulador `127.0.0.1:8185`. Incluye aprobación, autovalidación de miembros denegada, límites, repetición, historial protegido, dudas, revocación, semanas neutras/incompletas, nuevas rachas tras invalidación, deduplicación, compatibilidad con ajustes y paridad del cron. La cuenta de servicio del cron registra bonificaciones en el emulador.

Prueba con interfaz y Firestore reales contra el emulador: Bea presenta lavavajillas, Ana aprueba (12 → 7 €), Bea plantea duda, Ana acepta y retira (7 → 12 €). Criterios e importe original de la realización permanecen en el historial tras editar la tarifa. Comprobado a 320/390 px y escritorio sin desbordamiento horizontal.

Ninguna prueba modifica datos de producción. El usuario autorizó la publicación completa. Reglas publicadas y compiladas en Firebase el 17 de diciembre de 2026: versión activa Hoy · 11:57 a.m., hash31 156325943, 20129 caracteres normalizados. Web y funciones se despliegan juntas mediante GitHub–Vercel.

## Gestión y claridad — 17 de diciembre de 2026

La configuración está en Ajustes → Tareas extra y bonificaciones por racha y en los ajustes de Limpieza. El panel de compensaciones muestra por persona la deuda pendiente, los descuentos vigentes, las semanas asignadas completas y lo que falta para el siguiente premio. El historial puede filtrarse por persona e incluye fechas de realización, presentación, decisión y retirada. Un descuento retirado muestra cero como descuento actual y explica cuánto vuelve a la deuda.

El administrador dispone siempre de «Corregir / restablecer / retirar», incluso después de una duda resuelta. Puede cambiar persona, concepto, descripción, fecha, importe y estado, o añadir una compensación manual. Cada cambio exige motivo y conserva el registro original y las versiones anteriores. Restablecer vuelve a asignar el descuento a deuda disponible; no guarda crédito. Las bonificaciones por racha invalidadas requieren una validación manual explícita para saltarse esa invalidación. No se borran registros ni se modifica el importe original de las multas.

Las decisiones sobre dudas también pueden rectificarse con motivo. Descartar una duda anteriormente aceptada no restablece dinero automáticamente: el administrador decide expresamente el importe y el estado en el editor de corrección. La interfaz lo explica junto a esa decisión.

Presentaciones, aprobaciones, rechazos, dudas, decisiones, correcciones, cambios de ajustes y bonificaciones se registran en actividad con fecha, persona afectada, autor y motivo. Los recibos antiguos aportan sus eventos al registro mediante cálculo local, sin migración. El motor y el cron retiran bonificaciones cuyas semanas han dejado de cumplir las condiciones, incluso si se desactiva la política de nuevas rachas.

Validación: 66 pruebas unitarias/de acciones y cron aprobadas, más la prueba de reglas real en el emulador local. Incluye restablecer tras una duda, rectificar decisiones, editar repetidamente, historial protegido, compensación manual limitada a deuda y revocación del cron. Build correcto, detector UI sin hallazgos y lint limpio en componentes de Limpieza y utilidades modificados. Ajustes conserva tres errores de lint preexistentes (motion/User y avatar durante render). Interfaz real contra emulador: deuda 12 → 10 → 11 € al restablecer 2 € y corregirlo a 1 €, con fechas y actividad conservadas. Sin desbordamiento horizontal a 320/390 px. No se han modificado datos reales.

Publicación autorizada por el usuario, incluidos los nuevos permisos del administrador. Reglas publicadas y compiladas en Firebase el 17 de diciembre de 2026 a las 12:45, hash31 normalizado 3573233033/23400 caracteres. Código y funciones se publican juntos mediante la integración GitHub–Vercel.

## Lista simplificada y papelera — 17 de diciembre de 2026

Las realizaciones se separan en Pendientes, Descuentos activos, Historial y Papelera. La vista inicial prioriza asuntos pendientes; las retiradas y rechazadas quedan en Historial. Cada fila muestra tarea, persona, fecha, estado e importe descontado. Los criterios, comentarios y decisiones anteriores permanecen cerrados en «Detalles e historial». Hacer una tarea extra y consultar las rachas también son apartados plegables.

Las acciones tienen nombres separados y explican su efecto antes de guardar. «Eliminar», en Más opciones, exige motivo, cancela el descuento y mueve la realización a Papelera. Usa la corrección administrativa ya autorizada (`status: revoked`, `adminCorrection.hidden: true`); no cambia las reglas ni amplía permisos. Conserva la auditoría y el identificador de una bonificación automática, evitando que el cron la vuelva a generar. Recuperar registro devuelve la realización al Historial sin descuento; restablecer el descuento es una decisión distinta. La papelera es recuperable: no se ofrece un borrado irreversible.

Validación: 68 pruebas más prueba real de reglas contra el emulador, con eliminación y recuperación permitidas al admin y denegadas a miembros. Interfaz real sobre datos ficticios: descuento activo de 5 € eliminado → Papelera con 0 € → recuperación sin descuento en Historial, actividad conservada. Comprobado en escritorio y móvil 320/390 px sin desbordamiento; lint de archivos modificados y build correctos. Firebase conserva las reglas publicadas a las 12:45; no requiere nueva publicación de reglas.

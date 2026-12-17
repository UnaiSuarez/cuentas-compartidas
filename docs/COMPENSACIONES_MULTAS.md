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
- `cleaningRewardReviews`: dudas y resoluciones inmutables.
- `cleaningRewardControl/main`: revisión para serializar aprobaciones y ajustes, evitando gastar la misma deuda dos veces.

`fine.amount` permanece intacto. `attachCleaningRewards` añade únicamente datos derivados; `fineNetAmount` descuenta compensaciones válidas del resultado de recuperación/ajuste administrativo y limita el neto a cero. Cliente y cron usan el mismo motor. El historial de cada multa muestra original, compensaciones y descuentos retirados. Los ajustes del administrador siguen funcionando sobre el neto; el registro de ajuste fija su máximo antes de las compensaciones adicionales.

## Verificación local — 16 de diciembre de 2026

62 pruebas unitarias/de acciones y del cron aprobadas; prueba optativa adicional de reglas aprobada en `demo-cuentas-mobile`, emulador `127.0.0.1:8185`. Incluye aprobación, autovalidación de miembros denegada, límites, repetición, historial protegido, dudas, revocación, semanas neutras/incompletas, nuevas rachas tras invalidación, deduplicación, compatibilidad con ajustes y paridad del cron. La cuenta de servicio del cron registra bonificaciones en el emulador.

Prueba con interfaz y Firestore reales contra el emulador: Bea presenta lavavajillas, Ana aprueba (12 → 7 €), Bea plantea duda, Ana acepta y retira (7 → 12 €). Criterios e importe original de la realización permanecen en el historial tras editar la tarifa. Comprobado a 320/390 px y escritorio sin desbordamiento horizontal.

Ninguna prueba modifica datos de producción. El usuario autorizó la publicación completa. Reglas publicadas y compiladas en Firebase el 17 de diciembre de 2026: versión activa Hoy · 11:57 a.m., hash31 156325943, 20129 caracteres normalizados. Web y funciones se despliegan juntas mediante GitHub–Vercel.

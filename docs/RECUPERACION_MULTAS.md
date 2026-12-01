# Recuperación parcial de multas

Una multa nueva puede ofrecer recuperación parcial: 2 días adicionales desde que se registra y un 50 % de reducción por defecto. En Ajustes de limpieza se puede desactivar para multas futuras o cambiar el plazo (1–365 días) y el porcentaje (1–99 %). Los mínimos se eligen en los checklists; por defecto se seleccionan los pasos de barrer y fregar el suelo, no fregar platos.

## Funcionamiento

1. Al multar se congelan importe original, condiciones de recuperación y mínimos que todavía estaban pendientes. Los mínimos ya hechos no se reutilizan para obtener descuento.
2. Todas las multas de una persona y fecha forman un turno. Hay una única solicitud de recuperación por turno; usa el plazo más temprano de sus multas y exige todos los mínimos pendientes seleccionados.
3. La persona marca los mínimos que ha realizado y envía la solicitud antes del vencimiento. No se permite solicitar si aún quedan tareas/multas del turno por resolver ni si no hay otro miembro que pueda comprobarlo.
4. Se fija la lista de todos los demás miembros de la sala como revisores. Cada uno solo puede votar por sí mismo una vez. No se permite autovoto, aprobar en nombre de otros ni sustituir la lista de revisores.
5. El descuento solo se aplica con aprobación unánime. Cualquier objeción exige un motivo, rechaza la solicitud y mantiene el importe completo. No se puede enviar una segunda solicitud para ese turno.
6. Una solicitud enviada a tiempo puede revisarse después de vencer el plazo. No caduca por la tardanza de los revisores. Si un revisor sale de la sala, no se elimina su aprobación requerida ni se concede el descuento automáticamente; la solicitud puede quedar pendiente.

La recuperación no cambia la tarea de `missed` a `done` y no reinicia la racha de incumplimientos. No cobra ni transfiere dinero real: ajusta la multa contabilizada en el saldo del grupo.

## Importes e historial

`fine.amount` conserva siempre el importe original. El descuento se registra en `/groups/{groupId}/cleaningRecoveries/{date_memberId}` como una solicitud y sus votos. Se guardan importes originales en céntimos, reparto del descuento, mínimos, porcentaje, plazo, solicitante, revisores y fechas de solicitud/resolución.

Una lectura validada añade `approvedRecovery` únicamente en memoria, nunca al documento original de la multa. `fineNetAmount` calcula el importe final para saldo, desglose personal, fondo de multas, estadísticas y cron. Los importes y mínimos de una solicitud aprobada se comprueban contra las multas originales antes de aplicar su descuento.

Ejemplo: multa original 12 €, reducción aprobada 6 € (50 %), importe final 6 €. El historial muestra las tres cantidades. Si se rechaza, muestra que el descuento no se aplicó y el importe final sigue siendo 12 €.

El redondeo se hace sobre el total del turno y se reparte por identificador de multa para no multiplicar céntimos al dividirlo entre zonas. Si se revierte explícitamente otra multa del turno, las demás mantienen el reparto aprobado. Los duplicados históricos usan la misma multa canónica (más reciente, desempate por ID) en interfaz, cron y recuperación.

Cambiar ajustes no modifica multas ni solicitudes registradas. Las multas anteriores a esta función, sin condiciones de recuperación guardadas, conservan su importe y no reciben descuentos retroactivos. Revertir una multa sigue siendo una corrección explícita independiente.

## Verificación y publicación

### Actualización del 1 de diciembre de 2026

- Recuperaciones cerradas por defecto: resumen compacto con contador de activas e historial. Cada solicitud también es desplegable; las aprobadas no ocupan la pantalla. Resolver la última pendiente cierra automáticamente el panel.
- En una zona hecha, el administrador puede elegir **Revisar checks**, seleccionar uno o varios pasos e indicar un motivo. Solo se desmarcan esos pasos. La tarea conserva su responsable, sus definiciones congeladas y los otros checks realizados, incluidos los documentos antiguos que solo declaraban `done`.
- Si venció el margen de gracia, se registra el incumplimiento y se aplica la penalización por los checks seleccionados. Si aún queda margen, esos checks quedan pendientes. Se registra actor, motivo y checks cuestionados en tarea y actividad.
- Cliente y cron revisan también disputas antiguas fuera de los 14 días y sus reintentos `finePending`. Los documentos y multas previos conservan su importe.
- Las reglas restringen al administrador la creación, modificación o eliminación de los metadatos de disputa por check, manteniendo las otras operaciones existentes.
- Verificación: 49 pruebas unitarias/de acciones, prueba de reglas en emulador, build, y revisión visual en escritorio y móvil de 320/390 px. Ejemplo comprobado: 1 check cuestionado de 4, los otros 3 conservados y multa de 2 € con tarifa de 2 € por check. La validación visual se hizo con datos ficticios.

### Actualización del 30 de noviembre de 2026

Ampliación posterior a `0e44e9a`:

- El administrador puede **Validar como administrador** una recuperación que siga pendiente, incluidas las propias y las anteriores a esta ampliación. Debe indicar un motivo. La resolución guarda autor, nombre, motivo y fecha en `adminResolution`; no añade votos en nombre de nadie ni cambia los revisores originales.
- La operación es transaccional y solo permite `pending` → `approved`: no reabre solicitudes rechazadas o ya resueltas. Las reglas comprueban al administrador actual de la sala y conservan intactos los importes, mínimos y votos. Las validaciones registradas siguen siendo válidas tras un cambio de administrador.
- El cálculo compartido por cliente/cron reconoce esta validación y aplica el descuento congelado en la solicitud. Conserva la multa original y la racha. Un ajuste manual previo sigue fijando el máximo a cobrar; los descuentos no se suman dos veces.
- El fondo y las estadísticas agrupan visualmente por fecha y persona. Cada día muestra un total; al desplegar se ven responsables, zonas, checks, descuentos y anulaciones. No se fusionan ni migran documentos históricos.
- Verificación: 44 pruebas unitarias/de acciones, prueba de reglas en emulador (validación propia del admin, denegación a miembros, motivo inmutable) y flujo visual con datos ficticios a 320/390 px y escritorio. Publicación autorizada y reglas activas el 30 de noviembre («Hoy · 10:06 p.m.», hash31 `2346462952`, 12628 caracteres normalizados); web y funciones se despliegan conjuntamente desde `main`. La publicación registrada más abajo corresponde a la versión anterior `0e44e9a`.

- En ajustes de limpieza se puede elegir **Exigir aprobación de los demás miembros**. Está activado por defecto. Desactivarlo permite aplicar la reducción al declarar todos los mínimos completados dentro del plazo; es un modo de confianza acordado por el grupo.
- `requiresReview` se congela dentro de `fine.recoveryPolicy`. Las multas y solicitudes existentes siguen con su revisión original. Para resolver una multa anterior, el administrador puede ajustarla desde el fondo de multas.
- El administrador puede **reducir** el importe final o ponerlo a **0 € para anular** la multa, siempre indicando un motivo. La anulación conserva el registro y evita que reaparezcan duplicados de la misma tarea.
- `fine.amount` permanece inmutable. `adminAdjustment.amountCents` fija un máximo, con historial de importe anterior/nuevo, autor, fecha y motivo. El neto es el menor entre ese máximo y el resultado de la recuperación; las reducciones no se suman dos veces. Ni reducir ni anular cambia la tarea o reinicia la racha.
- Las reglas impiden que otros miembros añadan/modifiquen ajustes, borren su historial, alteren el importe original o reactiven una multa anulada. Los miembros tampoco pueden cambiar el administrador ni la configuración de limpieza. Se conservan las operaciones de corrección ya existentes del calendario.
- Revisión móvil de Dashboard, transacciones, liquidación, estadísticas, limpieza, chat y ajustes a 320/390 px, y escritorio a 1280 px. Corregidos desbordamientos, barra de navegación, descripciones truncadas, controles táctiles y formularios/listas editables. Vista aislada con nombres largos y datos sintéticos, sin escribir en Firebase real.
- 40 pruebas unitarias/de acciones, compilación correcta y prueba adicional optativa contra Firestore Emulator. La prueba del emulador usa únicamente `demo-cuentas-mobile` en `127.0.0.1:8185`: ajustes admin, historial e importes inmutables, revisión requerida/automática y autovotos.
- Para repetir la prueba de reglas: arrancar Firestore Emulator con `--project_id demo-cuentas-mobile --host 127.0.0.1 --port 8185 --rules firestore.rules`, y ejecutar `node --test tests/cleaning-rules.emulator.test.js` con `FIRESTORE_EMULATOR_HOST=127.0.0.1:8185`. En Windows el emulador necesita Java 21 y `-Duser.language=en -Duser.country=US` para mostrar correctamente sus errores.
- Publicación autorizada el 30 de noviembre de 2026: reglas compiladas y publicadas en Firebase (versión activa «Hoy · 9:41 p.m.», contenido normalizado de 11962 caracteres, hash31 `477095468`). La web y las funciones se publican juntas desde `main` mediante la integración GitHub–Vercel para compartir el cálculo de ajustes. Las comprobaciones del 2 de noviembre indicadas abajo corresponden a la versión anterior.

- 36 pruebas: cálculo y redondeo, plazos, mínimos pendientes, configuración, unicidad por turno, autovoto/voto doble, aprobación unánime, rechazo, revisión después del plazo, racha intacta, preservación de multas antiguas y paridad del cron.
- Build correcto. Lint de los archivos de la funcionalidad correcto; `AppContext.jsx` mantiene su error previo de Fast Refresh por exportar también `useApp`.
- Flujo visual probado con componentes reales y datos sintéticos: solicitud, revisión, rechazo, aprobación e historial original/descuento/final. Comprobado a 390 px sin desbordamiento horizontal.
- Reglas publicadas en Firebase el 2 de noviembre de 2026, con confirmación del usuario. Versión activa mostrada: «Hoy · 4:22 p.m.». Hash de contenido sin comentarios/espacios: `2036641279`.
- Prueba contra Firebase real con las dos cuentas de prueba en una sala aislada: autovoto rechazado por las reglas; aprobación 12 € → 6 €; rechazo conserva 12 €; documento original y tarea `missed` intactos. Al terminar se revirtieron las multas sintéticas y se retiró la sala de los perfiles, sin tocar la sala de pruebas del usuario.
- La web y las funciones de Vercel siguen sin desplegarse. La función está disponible en el código local; las funciones remotas necesitan su correspondiente despliegue para usar el importe neto en avisos.

Reglas del 1 de diciembre publicadas y compiladas en Firebase: versión activa Hoy · 12:01 p.m., hash31 2532292806, 13065 caracteres normalizados. Incluye procesamiento de revisiones antiguas y reintentos incluso sin días activos configurados.

### Dudas de otros miembros — 1 de diciembre de 2026
Cualquier miembro puede plantear una duda con motivo sobre uno o varios checks de una zona marcada como hecha. La solicitud no cambia los checks ni cobra una multa: queda en la sección plegable Dudas sobre checks. El administrador puede aceptar o descartar con motivo. Aceptar deja pendientes solo esos checks y aplica la penalización correspondiente si venció el margen; descartar conserva la tarea. Se guardan autor, motivos y resolución, sin modificar importes históricos. Se admite una solicitud por persona, zona y fecha; una tarea reasignada o completada de nuevo exige revisar/descartar la solicitud antigua. El admin conserva su corrección directa de checks.
Colección cleaningCheckReviews: autoría propia al crear, solo admin resuelve pending a accepted/rejected, sin editar después los motivos o la resolución. Actividad registrada en la misma transacción. Pruebas unitarias/de acciones: 51; prueba adicional de reglas contra emulador demo, y flujo visual a 320/390/1280 px con datos ficticios.

Reglas de dudas publicadas y compiladas el 1 de diciembre: versión activa Hoy · 12:17 p.m., hash31 1350223482 y 15339 caracteres normalizados. Prueba final de reglas contra emulador aprobada.

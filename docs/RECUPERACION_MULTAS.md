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

- 36 pruebas: cálculo y redondeo, plazos, mínimos pendientes, configuración, unicidad por turno, autovoto/voto doble, aprobación unánime, rechazo, revisión después del plazo, racha intacta, preservación de multas antiguas y paridad del cron.
- Build correcto. Lint de los archivos de la funcionalidad correcto; `AppContext.jsx` mantiene su error previo de Fast Refresh por exportar también `useApp`.
- Flujo visual probado con componentes reales y datos sintéticos: solicitud, revisión, rechazo, aprobación e historial original/descuento/final. Comprobado a 390 px sin desbordamiento horizontal.
- Reglas publicadas en Firebase el 2 de noviembre de 2026, con confirmación del usuario. Versión activa mostrada: «Hoy · 4:22 p.m.». Hash de contenido sin comentarios/espacios: `2036641279`.
- Prueba contra Firebase real con las dos cuentas de prueba en una sala aislada: autovoto rechazado por las reglas; aprobación 12 € → 6 €; rechazo conserva 12 €; documento original y tarea `missed` intactos. Al terminar se revirtieron las multas sintéticas y se retiró la sala de los perfiles, sin tocar la sala de pruebas del usuario.
- La web y las funciones de Vercel siguen sin desplegarse. La función está disponible en el código local; las funciones remotas necesitan su correspondiente despliegue para usar el importe neto en avisos.

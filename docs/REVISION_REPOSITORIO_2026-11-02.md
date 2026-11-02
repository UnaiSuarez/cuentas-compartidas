# Revisión del repositorio — 2 de noviembre de 2026

## Estado comprobado

- Rama `main`, commit `98a2d23` (2026-08-27): `feat: gastos recurrentes automáticos + el cron también avisa de saldo/limpieza`.
- Tras `git fetch origin`, `git rev-list --left-right --count HEAD...origin/main` devuelve `0 0`. No hacía falta integrar commits.
- Archivos locales previos sin seguimiento conservados: `.claude/launch.json`, `AGENTS.md`, `tools_build_depanas_220_public.py`.
- Stack según package.json: React 19, Vite 8, Tailwind 4, Firebase 12, Router 7; anime.js y Framer Motion para animación, Recharts, SheetJS y jsPDF para gráficos/importación/exportación.
- Dependencias instaladas desde `package-lock.json`, sin actualizar versiones ni modificar el lockfile. No se ha comprobado si cada librería coincide con la última versión publicada.

## Qué hace y cómo está organizado

Aplicación para gestionar la convivencia de grupos pequeños: dinero compartido, tareas de limpieza y comunicación. Un usuario puede tener varias salas; cada una conserva sus miembros, categorías, operaciones, calendario, multas y chat.

`src/App.jsx` decide entre splash, autenticación/perfil, selector de sala y aplicación. `NotificationGate` condiciona la entrada al permiso de notificaciones en navegadores compatibles. La navegación incluye dashboard, transacciones, liquidación, estadísticas, chat, ajustes y limpieza. Varias páginas se cargan con lazy imports.

`src/context/AppContext.jsx` mantiene sesión, sala activa y suscripciones Firestore a grupo, transacciones, mensajes, tareas, actividad y multas. Firebase Auth identifica al usuario. Los hooks escriben directamente en Firestore; `firestore.rules` es la barrera efectiva de autorización, además de las comprobaciones de interfaz.

`src/utils/calculateSettlement.js` calcula aportaciones menos partes en gastos y multas. Los gastos internos, incluidos los individuales, salen del fondo; el pagador es informativo. Los externos acreditan al pagador y debitan participantes sin tocar el fondo. El desglose incorpora `paidAsProxy`; el antiguo modelo `collectivePosition + peerPosition` ya no corresponde al código. Las transferencias sugeridas usan un algoritmo greedy, sin garantía de mínimo global.

Limpieza usa `calculateCleaningRotation.js` y `useCleaning.js`: rotación automática o asignación manual, zonas, checklists, tareas extra/históricas, justificaciones revisadas por otros miembros, multas e historial. Muchas tareas pendientes se calculan; se persisten asignaciones o excepciones.

Las plantillas `group.recurringTransactions` generan movimientos mensuales mediante `api/daily-reminders.js`. El mismo endpoint detecta faltas y envía resúmenes de limpieza y saldo. Requiere un cron externo y una cuenta de Firebase Auth con UID autorizado en reglas. No hay programación del cron en `vercel.json`.

Web Push pasa por `api/send-push.js`, Telegram por `api/send-telegram.js` y `api/telegram-webhook.js`. Hay soporte de envío Expo para tokens de una app companion; no se ha encontrado aquí una aplicación móvil completa. Los endpoints de envío verifican ID tokens Firebase con `api/_shared.js`.

## Hallazgos pendientes, por prioridad

### 1. Los roles de administrador no se imponen en Firestore

En `firestore.rules:87`, `allow update: if isMember()` permite a cualquier miembro cambiar cualquier campo del grupo, incluidos `createdBy`, `memberIds`, categorías y ajustes. La alternativa de unión tampoco exige conservar los miembros anteriores: solo restringe los campos modificados y que el solicitante esté en la lista nueva. Además, todos los autenticados pueden leer los grupos, incluidos los códigos.

Consecuencia: las restricciones de administrador de la UI se pueden saltar mediante el SDK. La regla de unión permite a un usuario autenticado reemplazar la lista de miembros con una que lo incluya. Hace falta separar permisos de admin, cambios ordinarios, unión y salida, y comprobar las diferencias de las listas. Hallazgo del código local; no se han leído las reglas desplegadas ni se ha intentado explotar producción.

### 2. Unirse a la primera sala podía fallar — corregido localmente y verificado con Firebase

`src/hooks/useAuth.js:137` lee todos los perfiles existentes mediante `Promise.all` antes de modificar `memberIds` y `groupIds`. Sin embargo, `firestore.rules:30-38` solo permite leer el perfil ajeno si el solicitante comparte una sala (salvo cuenta de servicio).

Un usuario que aún no comparte ninguna sala con esos miembros no puede realizar esas lecturas y la unión termina antes de registrarlo. Los datos para notificar deben cargarse cuando ya exista acceso, y un fallo de notificaciones no debería impedir la unión. Comprobado por lectura del flujo y las reglas; falta reproducción con emulador o cuentas de prueba.

Corrección posterior: `src/utils/joinGroup.js` actualiza pertenencia y perfil en una transacción antes de leer perfiles ajenos, normaliza el código y aísla errores de notificaciones. Cinco tests cubren entrada desde cero, errores de avisos, escritura fallida sin datos parciales, códigos/capacidad y repetición idempotente. Verificado además desde la interfaz local contra Firebase: Test Miembro sin salas entró con el código 9J3FYS, con grupo y perfil confirmados después. Las reglas nuevas se publicaron en Firebase Console con confirmación del usuario el 2 de noviembre de 2026. No se ha desplegado la web en Vercel.

### 3. Expulsar a un miembro deja una operación parcial

`src/hooks/useAuth.js:256` intenta modificar `/users/{targetUid}` para quitar `groupIds`, después de haber actualizado el grupo. `firestore.rules:38` permite escribir el perfil únicamente a su propietario, de modo que la segunda operación se rechaza incluso para el administrador.

El grupo pierde al miembro, pero el perfil expulsado conserva la sala y el administrador recibe un error. Requiere diseñar una actualización autorizada y coherente entre grupo y perfil, junto con la revocación de la sala activa en el cliente. Hallazgo estático; no se ejecutaron expulsiones reales.

### 4. El cron y la interfaz calculaban distinto las multas — corregido localmente

`src/hooks/useSettlement.js:40` usa `activeUniqueFines(fines)`, que elimina anuladas y duplicados por tarea. `api/daily-reminders.js:382` entrega todas las multas a `calculateBalances`, que resta las recibidas sin revisar estado ni duplicidad.

Reproducción local con datos sintéticos: aportación de 100 €, gasto interno de 40 € repartido entre dos personas, dos multas activas de 10 € para la misma tarea y otra anulada de 15 €. El saldo del aportante es **70 €** con el filtro de la interfaz y **45 €** con la llamada del cron. Los avisos pueden comunicar una deuda equivocada. La misma normalización debe aplicarse en todos los consumidores.

Corrección posterior autorizada: el cron aplica `activeUniqueFines` antes de calcular saldos e incorpora al array en memoria cada multa que acaba de guardar. Así, la deuda del aviso también refleja las multas creadas durante esa ejecución. Tres tests ejecutan el handler real con Firebase en memoria y envíos interceptados: paridad con la interfaz ante multas duplicadas/anuladas, ausencia de aviso falso por multa anulada e inclusión de una multa nueva sin duplicarla al repetir el cron. Pasan en Node 24 mediante `npm test`; lint de los archivos modificados y build correctos. Pendiente de despliegue.

### 5. Calidad automática y cobertura pendientes

ESLint devuelve **38 errores y 6 warnings**: variables no utilizadas, bloques catch vacíos, exports mixtos para Fast Refresh, estado dentro de effects y dependencias de hooks. No hay script de tests ni suite versionada detectada. Que compile no demuestra los permisos ni el correcto comportamiento de los flujos anteriores.

Observación adicional: `calculateOptimalPayments({a: 0.01, b: -0.01})` devuelve `[]`, por comparar estrictamente con `EPSILON = 0.01`. Confirmar si el producto acepta ignorar exactamente un céntimo antes de cambiar ese criterio.

## Verificación realizada

- Instalación reproducible con `npm ci` completada: 448 paquetes. Se utilizó Node 24.22.1 y una copia temporal de npm 11.6.2 porque npm no estaba en PATH.
- Build de producción con Vite 8.0.10: correcto. Aviso de chunk principal de aproximadamente 905 kB minificado / 273 kB gzip.
- ESLint con la configuración del repositorio: 38 errores y 6 warnings.
- Aserciones Node sobre datos sintéticos: ingresos, gasto interno, gasto externo y concordancia básica del desglose correctos; diferencia de multas y omisión de un céntimo reproducidas.
- Inspección del rewrite SPA existente en `vercel.json`; archivo conservado intacto. No se probaron recargas contra el hosting real.
- No se ejecutó el cron, no se enviaron notificaciones y no se escribieron datos en Firebase. No se verificaron despliegue, variables remotas, reglas publicadas ni programación externa.

## Cambios de esta revisión

La revisión inicial actualizó README y el contexto local AGENTS.md y añadió este informe. Posteriormente se corrigió el fallo 4 en `api/daily-reminders.js`, con tres tests en `tests/daily-reminders.test.js`, script `npm test` y configuración ESLint para tests Node. No se modifican las reglas, las dependencias ni el despliegue. Los documentos y PDF v2.1 siguen siendo históricos; el README deja constancia de esa limitación.

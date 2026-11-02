# Multas por check y reincidencia

En Limpieza → Ajustes se configura el importe inicial por check pendiente y el aumento por reincidencia: sin aumento, sumar una cantidad o multiplicar por un factor. La multa se genera al vencer el plazo, incluidos los días de gracia. Ejemplo: de 10 checks se completan 7; con 2 € por check, se cobran 3 × 2 € = 6 €.

La racha pertenece a la persona dentro de la sala, sin separarse por zonas. Todos sus checks de una fecha forman un turno: fallar en dos zonas ese día cuenta como un solo incumplimiento y todos los pendientes tienen el mismo precio unitario. Los registros siguen vinculados a su tarea para poder justificar, corregir o reasignar cada parte.

- Sumar 1 € con base de 2 € produce precios por check de 2 €, 3 €, 4 €…
- Multiplicar por 2 con base de 2 € produce 2 €, 4 €, 8 €…
- Completar todo el turno reinicia el precio para el siguiente incumplimiento. Completar una zona dejando otra pendiente no lo reinicia.
- Un turno enteramente justificado no aumenta ni reinicia la racha. Un turno con partes hechas y el resto justificadas se considera completado.
- Los incumplimientos de otras personas no modifican la racha propia. El historial anterior a la ventana de detección de 14 días también cuenta; no se crean multas nuevas para pendientes automáticos fuera de esa ventana.
- Las listas se congelan al persistir una asignación, un primer check o un resultado. Los registros antiguos sin lista congelada usan la lista disponible al resolverse.
- Cada multa nueva conserva checks pendientes, total de checks, precio unitario, precio base, modo/incremento y número de incumplimiento. El historial muestra el desglose. Las multas anteriores conservan su importe y formato; no hay una migración ni recálculo retroactivo.
- Una nueva multa tras revertir otra conserva el registro anterior, usando un identificador nuevo. Repetir el cron no vuelve a cobrar la misma multa activa.
- Si falla la escritura de una multa, la tarea conserva `finePending` y el siguiente pase puede recuperarla. El vínculo y la confirmación del cobro se guardan en la misma transacción que la multa.

En configuraciones nuevas, el importe inicial es 2 € por check y el aumento aditivo es 1 €, con multas desactivadas inicialmente. Configuraciones antiguas sin modo de progresión mantienen precio fijo hasta elegir uno en ajustes.

## Implementación

`src/utils/cleaningPenalty.js` contiene el motor compartido por `useCleaning.js` y `api/daily-reminders.js`. El cron carga todo el historial de tareas para determinar la racha, aunque solo detecta nuevos fallos en los últimos 14 días. Los importes se redondean a céntimos; se rechazan configuraciones negativas, multiplicadores menores que 1 y progresiones que excedan la precisión numérica admitida.

Los saldos siguen usando solo multas activas únicas. Las multas creadas durante el cron se incorporan al saldo de esa misma ejecución.

## Verificación y despliegue

- `npm test`: 21 pruebas de cálculo, cron y unión por código, con Firebase en memoria y envíos interceptados. Incluyen recuperación tras fallo de escritura y conservación de multas históricas tras cambiar tarifas/progresión.
- ESLint de los archivos modificados y build de Vite correctos. El repositorio conserva errores de lint anteriores en otros componentes y el aviso de tamaño del bundle.
- Comprobación local en Edge de escritorio y móvil: cambio de modalidad, guardado de multiplicador, desglose y ausencia de desbordamiento horizontal. Se usan componentes reales y datos sintéticos, sin sesión de Firebase.
- Reglas publicadas en el proyecto `cuentas-compartidas-b22f1` desde Firebase Console el 2 de noviembre de 2026, con confirmación del usuario. La consola valida y muestra la versión activa «Hoy · 3:38 p.m.». Coincidencia de contenido sin comentarios/espacios con el archivo local: hash 3640048827.
- Unión real comprobada desde la interfaz local: Test Miembro partió sin salas, introdujo `9J3FYS` y volvió a pertenecer a la sala de pruebas. Lectura posterior confirmó ambos miembros, `groupIds` del perfil y acceso al perfil del administrador. No se desplegó la web en Vercel ni se utilizó Firebase Emulator.

Para activar el cambio en producción hay que publicar el `firestore.rules` actualizado y desplegar la aplicación y sus funciones. Las reglas nuevas permiten `checklistItems` y `finePending` en las tareas que resuelve el cron y los campos del desglose en sus multas; conservan la compatibilidad con documentos antiguos. No hace falta migrar datos existentes. El orden recomendado es reglas primero y aplicación después.

Las reglas ya están publicadas; queda desplegar la aplicación y las funciones. La nueva condición de unión exige conservar a los miembros existentes, añadir únicamente al solicitante y no superar diez miembros.

## Consulta y cambios de tarifa

En Estadísticas de limpieza se puede desplegar cada persona para ver sus multas activas, fecha, tarea, checks pendientes, precio aplicado y total descontado del saldo. Las multas del sistema anterior se identifican sin inventar un desglose por check que no quedó guardado. El registro del fondo de multas muestra el mismo detalle.

Cambiar el precio inicial, el incremento o el multiplicador no actualiza `amount` en multas existentes. Los saldos suman los importes guardados, no vuelven a calcularlos desde los ajustes actuales. La tarifa nueva se usa al registrar multas posteriores; si un turno ya tiene una multa, sus otras zonas conservan el precio unitario fijado para esa persona y fecha. Revertir una multa por una corrección o justificante aprobado sigue siendo una operación explícita distinta de cambiar tarifas.

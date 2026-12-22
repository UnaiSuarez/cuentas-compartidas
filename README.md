# Cuentas Compartidas

Aplicación web de gestión de gastos e ingresos compartidos para grupos pequeños (familia, piso, amigos). Cada grupo tiene su propio fondo colectivo, chat en tiempo real y cálculo automático de quién debe a quién.

**Stack:** React 19 + Vite 8 + Tailwind CSS 4 + Firebase 12 (Auth + Firestore) + Vercel
**Estado revisado:** 2 de noviembre de 2026, código base `98a2d23`.

La revisión local, comprobaciones y problemas pendientes están en [Revisión del repositorio](docs/REVISION_REPOSITORIO_2026-11-02.md). La compilación pasa; el lint tiene errores pendientes. Esto no acredita el estado de producción.

---

## Características

- **Múltiples salas** — un usuario puede crear o unirse a varias salas; selector de sala activa
- **Rol de administrador** — el creador puede expulsar miembros, renombrar la sala y editar categorías; se transfiere automáticamente al abandonar
- **Transacciones** — ingresos al fondo, gastos internos individuales/comunes y gastos externos adelantados del bolsillo de un miembro
- **Saldos en tiempo real** — Firebase onSnapshot sincroniza al instante en todos los dispositivos
- **Transferencias sugeridas** — algoritmo greedy para compensar saldos positivos y negativos; no garantiza el mínimo global de transferencias
- **Desglose de saldo** — panel "¿Por qué tengo este saldo?" que explica aportaciones, parte en gastos y multas de cada miembro
- **Categorías editables** — cada sala puede personalizar sus categorías con icono y monto sugerido
- **Chat interno** — historial completo sin límite, mensajes de sistema asociados a operaciones de la sala
- **Estadísticas con toggle** — gráficos de mis datos vs. del grupo (pie, barras, línea temporal)
- **Limpieza compartida** — calendario por zonas, turnos automáticos/manuales, checklists, justificantes con revisión, multas e historial
- **Multas por check pendiente** — precio base configurable, aumento por reincidencia sumando o multiplicando y reinicio tras completar el turno. Racha global por persona, entre todas las zonas. [Funcionamiento y despliegue](docs/MULTAS_POR_CHECK.md).
- **Recuperación parcial** — mínimos pendientes realizados en 2 días extra y reducción del 50 % por defecto, configurables. Requiere aprobación de los demás; conserva multa original y racha. [Detalles](docs/RECUPERACION_MULTAS.md).
- **Operaciones recurrentes** — plantillas mensuales de ingresos y gastos, generadas por el cron externo
- **Notificaciones** — Web Push y Telegram; compatibilidad de envío a tokens Expo de una app companion
- **Importación Excel** — asistente para convertir hojas de cálculo en transacciones
- **Exportación** — Excel (.xlsx), PDF y CSV desde la lista de transacciones
- **18 avatares SVG** con animaciones nativas y 3 estados (normal, feliz, triste) según saldo
- **Dark/Light mode** persistido en localStorage
- **Responsive** — barra lateral en escritorio, barra inferior en móvil

---

## Instalación local

### 1. Clonar e instalar

```bash
git clone https://github.com/UnaiSuarez/cuentas-compartidas.git
cd cuentas-compartidas
npm ci
```

### 2. Crear proyecto Firebase

1. Ve a [console.firebase.google.com](https://console.firebase.google.com) → Crear proyecto
2. Activa **Authentication** → Proveedor Email/Contraseña
3. Activa **Firestore Database** (modo producción)
4. Ve a Configuración del proyecto → Tus apps → Web → Registra app
5. Copia los valores de configuración

### 3. Crear `.env.local`

```bash
cp .env.example .env.local
```

Edita `.env.local` con tus valores de Firebase:

```env
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=tu-proyecto.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=tu-proyecto
VITE_FIREBASE_STORAGE_BUCKET=tu-proyecto.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abc123
```

> Las variables deben empezar por `VITE_` para que Vite las inyecte en el bundle. Si algún valor está incompleto o en blanco, la app lanza `auth/api-key-not-valid`.

### 4. Reglas de Firestore

La fuente de verdad es [`firestore.rules`](firestore.rules). Publica ese archivo completo desde Firebase Console → Firestore → Reglas. No uses copias antiguas de las reglas: faltan permisos y colecciones de limpieza, recurrentes y Telegram.

### Horario personal de limpieza (día preferido y cambio de turno)

Con reparto automático y **un único día de limpieza por semana**, cada persona puede elegir su día preferido a partir del lunes siguiente y mover un turno a otro día de su misma semana. Se guarda un registro por persona, tipo y semana en `groups/{id}/cleaningSchedule`. El calendario, las multas y las bonificaciones por racha usan ese historial. Cada miembro solo escribe sus propios cambios y Firestore conserva las semanas cerradas. **Hay que publicar `firestore.rules` en Firebase Console** para que funcione.

Para volver a la versión anterior a esta función: `main` antes de fusionar esta rama es la versión anterior (commit `050e37f`); en Vercel también se puede promover el despliegue de producción previo.

Los permisos pendientes detectados en esta revisión se describen en [el informe](docs/REVISION_REPOSITORIO_2026-11-02.md); comprueba las reglas desplegadas antes de atribuirles el mismo comportamiento.

### 5. Índices Firestore

El flujo antiguo de pagos confirmados utilizaba este índice:

| Colección | Campo 1 | Campo 2 | Scope |
|-----------|---------|---------|-------|
| `payments` | `status` ASC | `createdAt` DESC | Collection |

> El cliente actual no consulta `payments`; se conserva como referencia para consumidores antiguos. Atiende los enlaces de creación de índices que produzcan las consultas activas.

### 6. Dominio autorizado en Firebase Auth

En Firebase Console → Authentication → Settings → Authorized domains, añade el dominio donde está desplegada la app (Vercel, localhost ya está incluido por defecto).

### 7. Arrancar en desarrollo

```bash
npm run dev
# http://localhost:5173
```

---

## Deploy en Vercel

1. Sube el repositorio a GitHub
2. Ve a [vercel.com](https://vercel.com) → New Project → importa el repositorio
3. En **Settings → Environment Variables** añade las 6 variables `VITE_FIREBASE_*` con sus valores reales
4. Haz **Deploy** (o Redeploy si ya existe)
5. Añade el dominio de Vercel en Firebase Auth → Authorized domains

> Las variables de entorno de Vercel se inyectan en tiempo de build. Después de añadirlas o modificarlas, siempre hay que hacer **Redeploy** para que surtan efecto.

---

## Solución de errores comunes

### `auth/api-key-not-valid` o página en blanco al cargar

**Causa:** alguna variable `VITE_FIREBASE_*` está vacía, truncada o mal copiada.

**Solución:**
1. Abre `.env.local` y verifica que las 6 variables tienen valores completos (no `AIzaSy...` sino el valor real)
2. En Vercel: Settings → Environment Variables → comprueba que están todas. Después haz **Redeploy**
3. Asegúrate de que las variables empiezan por `VITE_` (sin ese prefijo Vite no las incluye en el bundle)

---

### `Missing or insufficient permissions` al crear o unirse a una sala

Compara las reglas publicadas con `firestore.rules` e identifica la operación rechazada. El flujo actual guarda grupo y perfil juntos antes de leer perfiles ajenos, mediante `src/utils/joinGroup.js`; un fallo de notificaciones posterior no impide la unión. La versión local está verificada con una cuenta sin salas. Las reglas nuevas se publicaron el 2 de noviembre de 2026; la web desplegada necesita incluir también esta corrección.

---

### Error de índice en la consola de navegador (payments)

Esta consulta corresponde al flujo antiguo; el cliente actual ya no se suscribe a `payments`.

**Causa:** Firestore necesita un índice compuesto para la consulta `where status == 'pending' orderBy createdAt`.

**Solución:** el error en la consola incluye un enlace directo a Firebase Console que crea el índice con un clic. Alternativamente, créalo manualmente (ver punto 5 de este README).

---

### Página carga pero no aparecen datos / todo en blanco

**Causa frecuente:** bloqueador de anuncios (uBlock Origin, AdBlock) intercepta las peticiones a `firestore.googleapis.com`.

**Solución:** desactiva el bloqueador para el dominio de la app, o añade una excepción para `*.googleapis.com` y `*.firebaseio.com`.

---

### Los cambios de variables de entorno en Vercel no tienen efecto

**Causa:** Vite inyecta las variables en tiempo de compilación, no en tiempo de ejecución.

**Solución:** después de modificar cualquier variable en Vercel → Settings → Environment Variables, ve a Deployments y haz **Redeploy** (sin cache) del último despliegue.

---

### `auth/unauthorized-domain`

**Causa:** el dominio desde el que se accede no está en la lista de dominios autorizados de Firebase Auth.

**Solución:** Firebase Console → Authentication → Settings → Authorized domains → añadir el dominio (por ejemplo `mi-app.vercel.app`).

---

## Estructura del proyecto

```
src/
├── assets/avatars/         # 18 avatares SVG con animaciones nativas y 3 estados
├── components/
│   ├── Auth/               # AuthGate, SignIn, SignUp, ProfileSetup, GroupSetup, RoomSelector
│   ├── Chat/               # ChatWindow — mensajería en tiempo real
│   ├── Common/             # Navbar (sidebar desktop + barra inferior móvil)
│   ├── Dashboard/          # Dashboard, AvatarScene, BalanceCard, BalanceExplainer
│   ├── Settings/           # Ajustes: perfil, sala, categorías, admin tools
│   ├── Settlement/         # Liquidación de deudas (Tricount-style)
│   ├── Statistics/         # Gráficos con Recharts — toggle personal/grupo
│   └── Transactions/       # TransactionList + TransactionForm (3 modos)
├── config/
│   └── firebase.js         # Inicialización Firebase (singleton)
├── context/
│   └── AppContext.jsx       # Estado global + listeners Firestore realtime
├── hooks/
│   ├── useAuth.js           # Auth + grupos (create, join, leave, removeMember)
│   ├── useChat.js           # CRUD mensajes
│   ├── useSettlement.js     # Resumen de saldos y transferencias sugeridas
│   ├── useTransactions.js   # CRUD transacciones
│   └── useUsers.js          # Carga de perfiles
└── utils/
    ├── calculateSettlement.js  # Algoritmo greedy + calculateBalanceBreakdown
    ├── exporters.js            # Excel / PDF / CSV
    └── formatters.js           # Moneda EUR, fechas España
```

---

## Cómo funciona el cálculo de deudas

La fuente de verdad es `src/utils/calculateSettlement.js`.

| Operación | Efecto personal | Efecto en el fondo |
|-----------|----------------|-------------------|
| Ingreso | Acredita al aportante | Aumenta |
| Gasto interno individual o común | Debita la parte de cada participante; el pagador es informativo | Disminuye |
| Gasto externo (`external`) | Acredita al pagador y debita participantes | No cambia |
| Multa activa | Reduce saldo del sancionado | Se muestra en un fondo de multas separado |

El desglose personal es `contributed − expenseShare − fines`; `paidAsProxy` informa quién pagó físicamente. Con miembros y participantes completos, sin multas, la suma de saldos coincide con el fondo; con multas activas únicas, equivale al fondo menos esas multas. Las bajas y datos antiguos requieren revisar los participantes conservados.

El algoritmo greedy sugiere transferencias entre deudores y acreedores. Si sobra saldo positivo o negativo, queda una posición colectiva sin compensar. El cliente actual no usa confirmaciones en `payments`.

---

## Seguridad

- Contraseñas gestionadas por Firebase Auth (almacenamiento seguro, nunca en texto plano)
- Reglas de Firestore: cada usuario escribe su propio perfil; las subcolecciones del grupo requieren pertenencia, con permisos adicionales para la cuenta del cron. Los documentos de grupos son legibles por usuarios autenticados. Hay restricciones de admin pendientes de reforzar (ver informe).
- Variables de entorno nunca en el repositorio (`.gitignore` incluye `.env*`)
- Las Firebase API keys que van al cliente son públicas por diseño (su seguridad depende de las reglas de Firestore, no de mantenerlas secretas)

---


## Servicios adicionales y verificación

- `api/send-push.js`: envío Web Push con token Firebase y claves VAPID.
- `api/send-telegram.js` y `api/telegram-webhook.js`: envío y vinculación de Telegram.
- `api/daily-reminders.js`: endpoint para un cron externo, genera recurrentes y procesa limpieza y avisos de saldo. El repositorio no programa su ejecución en Vercel.
- Variables públicas/privadas de notificaciones: ver `.env.example`. El cron requiere además `CRON_SECRET`, `CRON_SERVICE_EMAIL` y `CRON_SERVICE_PASSWORD` en servidor. Su usuario debe coincidir con el UID autorizado en `firestore.rules`. Nunca uses prefijo `VITE_` para secretos del servidor.
- `npm run build` compila; `npm run lint` comprueba calidad; `npm test` ejecuta las regresiones del cron con Firebase en memoria y sin envíos reales (probado con Node 24).
- El acceso pasa por `NotificationGate`: en navegadores compatibles se exige conceder permiso; denegarlo bloquea la entrada.
- El manual y documento técnico v2.1, incluidos sus PDF, son material histórico y no reflejan todas las funcionalidades actuales.

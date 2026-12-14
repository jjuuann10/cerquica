# Decisiones de Arquitectura y Proceso: Cuentas Ligeras, Hogares Compartidos (N:M), BYO-R2 y Pestaña «Marco» Compacta

**Fecha:** 2026-12-14
**Estado:** Implementado y verificado (`typecheck`, 80 tests en 25 suites, `lint` y `next build` en verde)
**Migración SQL asociada:** [`src/db/migrations/0002_users_homes_byo_r2.sql`](../../../src/db/migrations/0002_users_homes_byo_r2.sql)
**Referencia visual Stitch:** Pantalla

---

## 1. Contexto y Evolución del Diseño

Cerquica nació como un marco digital de un único emisor hacia un único marco físico en casa. Tras añadir soporte multi-marco (`0001_multi_frame.sql`), surgieron dos necesidades reales al proyectar Cerquica como herramienta open source y familiar:

1. **Colaboración familiar sin abrir el almacenamiento al público general:**
   - Un mismo marco físico (por ejemplo, *Casa de los abuelos*) necesita recibir recuerdos de varias personas (hijos, nietos, pareja), y una misma persona puede pertenecer a varios marcos distintos (*Casa de mis padres* como propietario y *Casa de mis abuelos* como miembro).
   - Al mismo tiempo, quien despliega Cerquica en Vercel + Neon + Cloudflare R2 no quiere un registro público abierto donde desconocidos consuman su cuota gratuita de 10 GB en R2, pero sí quiere poder invitar a familiares a su Hogar y permitir que otros usuarios creen sus propios Hogares aportando su propio bucket de R2.
2. **Ergonomía móvil en `/enviar` → pestaña «Marco»:**
   - Acumular en una sola vista vertical el selector de marcos, el estado, el enlace de tablet, los abrazos recibidos, los ajustes completos, el panel de almacenamiento R2 y el historial provocaba un scroll vertical demasiado largo en móvil.
   - La sección de *«Abrazos recibidos»* ya estaba cubierta de forma mucho más natural por las notificaciones Web Push instantáneas.

---

## 2. Decisiones Arquitectónicas Clave

### 2.1 Modelo de Dominio N:M (`1 Hogar = 1 Marco físico`)
- **Decisión:** En lugar de introducir una capa intermedia redundante (`homes` separado de `frames`), cada fila de `frames` representa a la vez un **Hogar** y su **Marco físico**, vinculado N:M a `users` mediante `home_members(frame_id, user_id, role)`.
- **Por qué:** Evita duplicar configuraciones, simplifica todas las consultas por `frameId` y mantiene 100 % la compatibilidad con el emparejamiento de tablets (`/marco`) y las migraciones previas.
- **Separación estricta de códigos:**
  - `pair_code`: vincula una tablet física al modo `/marco` (acceso de solo visualización + reacciones).
  - `invite_code`: invita a un familiar a unirse al Hogar en `/unirse?code=...` (acceso de emisor en `/enviar`). Se puede regenerar en cualquier momento desde *Estado del marco* sin afectar a las tablets ya emparejadas ni a los miembros actuales.

### 2.2 Cuentas Ligeras por Invitación (sin registro público ni SMTP/OAuth externo)
- **Decisión:** No existe botón ni endpoint público de registro en `/enviar/login`. Las contraseñas se almacenan con `crypto.scrypt` + sal aleatoria de 16 bytes (`src/lib/crypto.ts`) y las cookies `HttpOnly` firmadas (`cerquica_sender`) incluyen ahora `userId`.
- **Arranque inicial (Bootstrap del fundador):**
  - Cuando la tabla `users` está vacía (`GET /api/auth/bootstrap-status` → `{ needsBootstrap: true }`), `/enviar/login` muestra el formulario de creación de la cuenta fundadora (`isInstanceAdmin = true`).
  - Exige validar `SENDER_PASSWORD` del `.env` en `POST /api/auth/bootstrap` y reclama automáticamente todos los marcos y suscripciones Web Push previos (`claimExistingDataForAdmin`).
  - Una vez existe el primer usuario, `POST /api/auth/bootstrap` responde `409 Conflict` y `/enviar/login` pasa a mostrar únicamente el inicio de sesión (`usuario + contraseña`).
- **Alta exclusivamente por enlace de invitación (`/unirse?code=...`):**
  - Un visitante con sesión iniciada se une al Hogar como `member` en un solo clic.
  - Un visitante sin sesión puede crear su cuenta ligera (`displayName`, `username`, `password`) o iniciar sesión con una existente en la misma pantalla y entrar inmediatamente como `member`.
- **Por qué:** Cero dependencias de pago (ni Auth0, ni Clerk, ni servidor SMTP), despliegue *self-hosted* trivial en 5 minutos y control total del dueño de la instancia sobre quién entra.

### 2.3 Almacenamiento BYO-R2 por Hogar y Deduplicación Inteligente
- **Decisión:** Cada Hogar (`frames`) añade la columna opcional `r2_config_enc`, que guarda un JSON cifrado en reposo con **AES-256-GCM** derivado de `SESSION_SECRET` (`encryptJsonSecret` / `decryptJsonSecret` en `src/lib/crypto.ts`).
- **Reglas de aprovisionamiento:**
  - Si crea el Hogar el `instanceAdmin`: usa por defecto el R2 de `.env` (con opción voluntaria de conectar un R2 propio).
  - Si crea el Hogar cualquier otro usuario (p. ej. un familiar que se registró por invitación y ahora quiere montar otro marco para los abuelos): **la instancia aloja gratis sus metadatos en Postgres, pero obliga a introducir credenciales propias de Cloudflare R2**, verificadas en vivo mediante `HeadBucketCommand` (`POST /api/sender/frames/test-r2`) y acompañadas de un botón de copia rápida del JSON de CORS exacto para el origen actual.
- **Envío simultáneo a múltiples Hogares (`FormularioMedia.tsx`):**
  - El backend expone por marco un identificador opaco `storageGroup` (`"default"` para el R2 de la instancia o `custom:<accountId>:<bucketName>` para BYO-R2).
  - Al publicar en varios Hogares a la vez, el cliente agrupa los destinos por `storageGroup`: si dos Hogares comparten bucket, sube el archivo una sola vez (deduplicación real con conteo de referencias al borrar); si pertenecen a buckets distintos, realiza una subida independiente a cada bucket.
- **Proxy de medios privados (`/api/media/[...key]`):**
  - Resuelve el bucket correcto para el `frameId` del marco o buscando el propietario de la clave (`findFrameForMediaKey`), manteniendo los buckets 100 % privados sin exponer URLs públicas permanentes ni credenciales al cliente.

### 2.4 Control de Acceso por Rol (`owner` vs `member`) y Experiencia en `/marco`
- **Matriz de permisos aplicada en servidor (`requireFrameAccess` en `src/lib/auth.ts`) y en UI:**
  - `member`: puede ver el Hogar en `/enviar`, abrir `/marco?frameId=...`, subir fotos/vídeos/notas, consultar el historial completo, editar o borrar **únicamente sus propios recuerdos** (`authorUserId === user.id`) y abandonar el Hogar (*Salir de este hogar*).
  - `owner`: hereda todo lo anterior más ajustes del marco, fijar/desfijar recuerdos, recarga remota, gestión de miembros e invitación (copiar/regenerar/expulsar), borrado/edición de cualquier recuerdo, panel de espacio R2 y respaldo `.zip`, y renombrado/eliminación del Hogar.
- **Autoría real en `/marco`:**
  - Cada recuerdo almacena `author_user_id` y `author_name`.
  - En `RegaloPendiente.tsx`, los regalos sin abrir agrupan autores de forma natural (*«Marta os ha mandado algo»*, *«Marta y Juan os han mandado algo»*, *«Marta, Juan y 1 más os han mandado algo»*) y cada paquete muestra el distintivo `Regalo de <autor>`.
  - En `VisorCuadro.tsx`, las postales se firman con `— <authorName>` y las fotos muestran el autor junto a la ubicación y la fecha cuando difiere del `senderName` principal del marco.
- **Notificaciones Web Push por Hogar:**
  - `push_subscriptions.user_id` vincula cada suscripción al usuario autenticado.
  - Cuando alguien en casa pulsa *«❤️ Te echo de menos»* en un marco, `notifyMissYou` consulta `listPushSubscriptionsForFrame(frameId)` y avisa exclusivamente a los miembros de ese Hogar.

### 2.5 Rediseño Compacto de la Pestaña «Marco» en `/enviar` (Stitch v2)
- **Decisión de diseño:** Reemplazar la lista vertical larga por un **hub compacto de navegación en 2 niveles** diseñado y aprobado primero en Google Stitch.
- **Cambios clave en UI:**
  - **Cabecera limpia:** Se elimina el botón `Ver marco` de la barra superior y se suprime por completo el banner y la sección *«Abrazos recibidos»*.
  - **Tarjeta `MARCO ACTIVO`:** Muestra el marco seleccionado (por defecto si solo hay uno), píldoras rápidas de cambio cuando el usuario pertenece a 2 o más Hogares, cajón plegable `+ Gestionar` (renombrar, eliminar y crear nuevo Hogar con formulario BYO-R2) y el botón ancho **`Ver marco`** directamente debajo apuntando a `/marco?frameId=<activeFrameId>`.
  - **4 botones táctiles → subvistas con barra `← Volver`:**
    1. **Estado del marco** (última conexión, enlace mágico de la tablet, recarga remota, notificaciones push y gestión de miembros/invitación del Hogar).
    2. **Ajustes del marco** (solo `owner`: datos del marco, ciudades, horario nocturno, intervalo y carta de estreno).
    3. **Respaldo y espacio en R2** (solo `owner`: barra de uso de 10 GB, exportación `.zip` y archivos pesados).
    4. **Recuerdos enviados (`n`)** (buscador integrado directo en la subvista, distintivo de autor por recuerdo, modal de edición superpuesto y controles según rol).

---

## 3. Compatibilidad Retroactiva y Seguridad

- **Cookies heredadas:** Si existía una sesión `cerquica_sender` sin `userId` antes de activar cuentas ligeras, `resolveSenderAuth` la mapea al `instanceAdmin` si ya existe (o mantiene el modo propietario heredado cuando aún hay 0 usuarios en BD), evitando cierres de sesión abruptos ni roturas en entornos de desarrollo.
- **Migración aditiva e idempotente (`0002_users_homes_byo_r2.sql`):** Utiliza `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` y rellena `invite_code` para marcos preexistentes sin borrar ni bloquear datos de producción.
- **Protección de secretos:** Las claves BYO-R2 nunca vuelven en ninguna respuesta JSON (solo `hasCustomR2: boolean` y `bucketLabel`), y el endpoint `/api/sender/reactions` también exige pertenencia verificada al Hogar (`requireFrameAccess`).

---

## 4. Verificación Ejecutada

Todas las comprobaciones se ejecutaron tras los cambios finales con código de salida `0`:

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Tipos TypeScript | `npm run typecheck` | 0 errores |
| Tests unitarios e integración | `npm test` | **25 archivos, 80/80 tests en verde** (incluyendo `crypto.test.ts`, `homes-auth.test.ts`, `EnviarClient.test.tsx` y `MarcoClient.test.tsx`) |
| Linter | `npm run lint` | 0 warnings, 0 errores |
| Build de producción | `npm run build` | Compilación limpia de las 33 rutas App Router (incluyendo `/unirse`, `/api/auth/bootstrap*`, `/api/invites/[code]*` y `/api/sender/frames/[id]/members*`) |

---

## 5. Checklist de Despliegue en Producción (pendiente de ejecutar cuando quieras subir)

1. Aplicar [`src/db/migrations/0002_users_homes_byo_r2.sql`](../../../src/db/migrations/0002_users_homes_byo_r2.sql) en Neon Postgres.
2. Hacer commit, push a GitHub y desplegar en Vercel.
3. Abrir `/enviar/login` por primera vez para crear la cuenta fundadora (`instanceAdmin`) usando tu `SENDER_PASSWORD` actual: heredará automáticamente tus marcos y suscripciones push.

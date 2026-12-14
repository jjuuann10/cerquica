# Tareas y Roadmap — Cerquica

Lista viva de tareas pendientes, en curso y completadas del proyecto.

---

## Próximas tareas (Backlog)

- [ ] **Montaje físico definitivo en la tablet Lenovo Tab M10 (3ª Gen)**
  - Activar *Protección de batería* (40 % – 60 %) en ajustes de Lenovo.
  - Configurar Fully Kiosk Browser apuntando a `/marco` en pantalla completa, arranque automático y pantalla siempre encendida.
  - Emparejar mediante enlace mágico y verificar modo offline + modo noche.

---

## Completadas

- [x] **Rediseño compacto de la pestaña «Marco» en `/enviar` (móvil)** — cabecera limpia sin `Ver marco` ni sección de abrazos recibidos, tarjeta `MARCO ACTIVO` con selector de marcos, cajón `+ Gestionar` y botón `Ver marco` justo debajo apuntando a `/marco?frameId=<marcoActivo>`, y 4 botones táctiles hacia subvistas de detalle con botón `← Volver` (*Estado del marco*, *Ajustes del marco*, *Respaldo y espacio en R2* y *Recuerdos enviados (`n`)* con buscador integrado), siguiendo el diseño aprobado en Google Stitch.
- [x] **Cuentas ligeras, Hogares compartidos (N:M) y almacenamiento BYO-R2 por Hogar** — migración `0002_users_homes_byo_r2.sql` con tablas `users` (`scrypt`) y `home_members` (`owner` | `member`), bootstrap único de `instanceAdmin` en `/enviar/login` sin registro público, invitaciones `/unirse?code=...` con alta ligera o unión en 1 clic, BYO-R2 cifrado con AES-256-GCM obligatorio para Hogares creados por usuarios no admin (con prueba en vivo y copia rápida de CORS), deduplicación por `storageGroup` en envíos multi-Hogar, RBAC completo en API y UI, atribución de autoría en `/marco` y Web Push filtrado por miembros del Hogar. Documentación completa en `docs/superpowers/specs/2026-12-14-hogares-byo-r2-y-marco-compacto.md`.

- [x] **Soporte multi-marco en la app del emisor (`/enviar`)** — tabla `frames`, columna `frame_id` en `memories`/`reactions`/`frame_settings`, migración `0001_multi_frame.sql`, sincronización aislada `sync/<frameId>/version.json`, emparejamiento por código de marco, selector de marcos en `/enviar`, envío simultáneo a varios marcos sin borrar medios compartidos antes de tiempo y caché offline por marco.
- [x] **Subida múltiple y lectura automática de EXIF en `/enviar`** — selección múltiple de fotos/vídeos con lista editable por recuerdo, barra rápida «Aplicar a todas» y extracción automática de fecha de captura y GPS con geocodificación inversa (`/api/sender/reverse-geocode`) vía `exifr`.
- [x] **Recarga remota y fijado de recuerdos desde `/enviar`** — banner de recuerdo fijado en `PanelMarco` con vuelta rápida al carrusel y botón «Actualizar marco» que incrementa `reload_nonce` en `sync/<frameId>/version.json` para actualizar el Service Worker y recargar `/marco` remotamente.
- [x] **Exportación / archivo de recuerdos (respaldo local)** — endpoint `/api/sender/storage` con uso real en Cloudflare R2, lista de archivos/vídeos más pesados con descarga o borrado individual y descarga de respaldo `.zip` (fotos, vídeos opcionales y `recuerdos.json`) en el navegador con `fflate`.
- [x] **MVP completo de Cerquica (`/marco` y `/enviar`)** — sobre de estreno, buzón acumulativo de regalos FIFO, modo cuadro limpio con pie en esquina inferior derecha, menú con gesto *swipe up*, galería por meses, globo terráqueo 3D offline, modo noche y soporte PWA offline.
- [x] **Auditoría de seguridad y despliegue en producción** — Cloudflare R2 100 % privado con proxy autenticado `/api/media/[...key]`, rate limiting por IP, CSP y cabeceras de seguridad, despliegue en Vercel + Neon Postgres + R2.
- [x] **Despertar temporal de 15 minutos desde Modo Noche** — botón *«Despertar 15 min»* al tocar la pantalla dormida con resincronización inmediata y vuelta automática a descanso.
- [x] **Resúmenes automáticos en la galería** — generación automática de películas por viajes/ciudades y por meses con reproductor a pantalla completa (`ReproductorResumen`).
- [x] **Notificaciones personalizadas y corazones en el punto del toque** — título `{persona} te extraña ❤️`, corazones en fotos sin notificación push y apareciendo exactamente donde se pulsa.
- [x] **Modal superpuesto de edición de recuerdos** — ventana emergente con vista previa de la publicación para editar texto, ubicación y fecha.
- [x] **Fecha del recuerdo junto a la ubicación** — fecha de hoy por defecto, editable al subir y al editar, visible junto a la ubicación en el marco y en los regalos.
- [x] **Nueva paleta de alto contraste en el globo terráqueo** — océano azul marino, continentes verde salvia oscuro y etiquetas de ciudades sobre cápsulas oscuras legibles desde lejos.
- [x] **Mejoras de UX en `/enviar` y Modo Reposo nocturno** — eliminado el scroll horizontal en móvil, tope de 3 abrazos recibidos, historial compacto de 3 recuerdos + modal «Ver más» con buscador por texto/ubicación/fecha, y modo noche siempre visible en modo reposo con reloj tenue y botón de despertar 15 min.

# Registro de Errores y Soluciones — Cerquica

Documento vivo donde se registran los fallos detectados durante el desarrollo, pruebas y producción de Cerquica, junto con su causa raíz y la solución aplicada.

---

## 1. Subidas firmadas a Cloudflare R2 rechazadas por AWS SDK v3 (`CRC32` y `Cache-Control`)
- **Síntoma:** Al subir fotos o vídeos con presigned `PUT` generados por `@aws-sdk/client-s3` v3.800+, Cloudflare R2 rechazaba la petición o descartaba la cabecera `Cache-Control`.
- **Causa raíz:** AWS SDK v3 activa por defecto `requestChecksumCalculation: "WHEN_SUPPORTED"`, incrustando checksums CRC32 vacíos en las URLs firmadas que R2 no acepta. Además, `Cache-Control` no se incluía en `signableHeaders`.
- **Solución:** En `src/lib/r2.ts` se configuró `requestChecksumCalculation: "WHEN_REQUIRED"`, `responseChecksumValidation: "WHEN_REQUIRED"` y `signableHeaders: new Set(["content-type", "cache-control"])`, y se pasó `Cache-Control` en `uploadBlobWithProgress` (`src/lib/media-client.ts`).

## 2. Fallo TLS en Cloudflare R2 por estilo de URL virtual-hosted
- **Síntoma:** Las peticiones S3 desde el servidor hacia `https://<bucket>.<account>.r2.cloudflarestorage.com` fallaban en el handshake TLS.
- **Causa raíz:** El certificado wildcard `*.r2.cloudflarestorage.com` solo cubre un subdominio; al prefijar el nombre del bucket, el subdominio pasa a dos niveles y falla la validación TLS.
- **Solución:** Se activó `forcePathStyle: true` en el cliente `S3Client` (`src/lib/r2.ts`) para usar `https://<account>.r2.cloudflarestorage.com/<bucket>/...`.

## 3. Imágenes de R2 no cacheadas por el Service Worker (respuestas opacas `status: 0`)
- **Síntoma:** En modo offline, las fotos del marco no se recuperaban de caché aunque el Service Worker estuviera activo.
- **Causa raíz:** Las etiquetas `<img>` cross-origin sin `crossOrigin="anonymous"` devuelven respuestas opacas (`status: 0`) que el SW no puede validar ni guardar de forma segura. Además, al hacer R2 100 % privado con redirección `302` desde `/api/media/[...key]`, las respuestas redirigidas no deben guardarse crudas en caché.
- **Solución:** Se añadió `crossOrigin="anonymous"` a todas las imágenes del marco, se migró la entrega de medios a un proxy autenticado `/api/media/[...key]` (redirección temporal 15 min firmada) y `public/sw.js` materializa una respuesta limpia `200 OK` en caché (LRU 250 imágenes), dejando pasar peticiones `Range` / vídeos en streaming nativo.

## 4. El carrusel de fotos se reiniciaba con intervalos ≥ 30 segundos
- **Síntoma:** Al configurar un intervalo de presentación igual o superior a 30 s, la foto no avanzaba nunca.
- **Causa raíz:** El reloj interno de `MarcoClient.tsx` actualiza `now` cada 30 s para el modo noche; ese cambio reconstruía `deck` y reiniciaba el `useEffect` del temporizador del carrusel antes de que llegase a dispararse.
- **Solución:** Se desacopló la clave de día (`madridDayKey` en formato `YYYY-MM-DD` en `Europe/Madrid`) y el `useEffect` del carrusel depende únicamente de valores primitivos estables (`slideshowIntervalSec`, `currentItemKind`, `currentMemoryId`, `safeIndex`).

## 5. Fotos recién enviadas no aparecían en el marco durante horario nocturno
- **Síntoma:** Al subir una foto de madrugada (entre las 23:00 y las 08:00), el marco seguía completamente en negro aunque el recuerdo estaba correctamente guardado en R2 y Postgres.
- **Causa raíz:** El modo noche tenía prioridad absoluta sobre `gift_inbox` y pausaba el polling sin ofrecer ninguna forma de despertar el marco temporalmente.
- **Solución:** Se añadió un despertar temporal de 15 minutos (`wakeOverrideUntilMs` en `src/lib/frame-logic.ts` y botón *«Despertar 15 min»* en `ModoNoche.tsx`) que sincroniza al instante, avisa si hay regalos esperando y vuelve a dormir automáticamente al agotarse los 15 minutos.

## 6. Notificaciones «Te echo de menos» sin nombre y spam al dar «me gusta» a fotos
- **Síntoma:** Al pulsar *«Te echo de menos»* y elegir un familiar, llegaba una notificación sin nombre (*«Te echan de menos desde casa»*) y además cada doble toque sobre una foto disparaba notificaciones al móvil.
- **Causa raíz:**
  1. El menú superpuesto (`ControlesMarco`) vivía dentro de `<main>` sin bloquear `onTouchStart`/`onTouchEnd`, por lo que tocar dos botones seguidos en el menú propagaba un doble toque fantasma al fondo 0,25 s antes del `onClick` del familiar. Ese toque fantasma enviaba `fromMember: null`, disparaba el aviso anónimo y consumía el margen antispam de 60 s, bloqueando el aviso real con el nombre.
  2. El doble toque en una foto enviaba `kind: "miss_you"` y `POST /api/frame/reactions` lanzaba notificaciones push para todos los tipos (`miss_you` y `heart`).
- **Solución:**
  - `MarcoClient.tsx` ignora gestos de fondo cuando hay cualquier overlay abierto e ignora eventos de ratón sintéticos tras un toque real.
  - El doble toque sobre fotos envía `kind: "heart"` (silencioso) y hace brotar el corazón en las coordenadas exactas `(x, y)` del toque.
  - `POST /api/frame/reactions` solo dispara push cuando `kind === "miss_you"` y nunca consume el cooldown con corazones de fotos.
  - El título de la notificación pasó al formato `{persona} te extraña ❤️` (`src/lib/notifications.ts`).

## 7. Bajo contraste en el globo terráqueo interactivo (países claros con texto blanco)
- **Síntoma:** Desde cierta distancia, los nombres de las ciudades en blanco sobre los continentes en tono pergamino claro (`#D8CCB8`) se confundían y costaba leerlos.
- **Causa raíz:** Los países usaban un color demasiado claro y las etiquetas de ciudad se pintaban directamente en `#FBF6EE` sin fondo de contraste.
- **Solución:** En `src/app/marco/components/GloboInteractivo.tsx` se rediseñó la paleta del globo a un atlas nocturno de alto contraste (océano azul marino profundo `#0C1C30`–`#183556`, continentes en verde salvia oscuro `#2E4A3E` con fronteras definidas `#6D9482`, pines coral/dorado luminosos y etiquetas de ciudad dentro de cápsulas oscuras con texto crema nítido).

## 8. Edición limitada en el historial de publicaciones y fecha no editable
- **Síntoma:** Al pulsar *«Editar»* en el historial de `/enviar`, solo se abría un campo de texto inline muy básico sin poder modificar ubicación ni fecha, y la fecha no aparecía junto a la ubicación en las fotos del marco.
- **Causa raíz:** El editor inline original solo enviaba `caption` y `createdAt` no se exponía ni en los formularios de subida ni en el endpoint `PATCH /api/sender/memories/[id]`.
- **Solución:** Se creó un modal superpuesto completo sobre la publicación en `HistorialRecuerdos.tsx` para editar pie de foto, ubicación (con autocompletado) y fecha; se añadió selector de fecha (hoy por defecto) en `FormularioMedia.tsx`, `FormularioNota.tsx` y la API (`POST`/`PATCH`), y se muestra la fecha junto a la ubicación en `VisorCuadro.tsx` y `RegaloPendiente.tsx`.

## 9. Notificaciones Web Push retrasadas o silenciadas en iPhone (APNs y cooldown de 60 s)
- **Síntoma:** Al pulsar *«Te echo de menos»* desde el marco, en iOS algunas notificaciones no llegaban o quedaban silenciadas cuando dos personas pulsaban seguidas.
- **Causa raíz:**
  1. `webpush.sendNotification` no enviaba `{ TTL: 86400, urgency: "high" }`, por lo que Apple APNs podía retrasar o descartar el aviso en reposo.
  2. El cooldown global de 60 s bloqueaba avisos reales cuando dos familiares pulsaban seguidos (por ejemplo con 15–30 s de diferencia).
  3. `/enviar` no refrescaba el registro de `/sw.js` al abrirse ni tenía un botón de diagnóstico para renovar o probar la suscripción push.
- **Solución:** Se añadió `{ TTL: 86400, urgency: "high" }` y logging detallado de errores APNs en `src/lib/notifications.ts`, se redujo el cooldown a 10 s, se añadió `POST /api/sender/push/test` + botón *«Probar aviso»* y renovación limpia de suscripción en `PanelMarco.tsx`, y se registra `/sw.js` al cargar `/enviar`.

## 10. Fotos invisibles en España durante partidos de LaLiga (bloqueo ISP a Cloudflare R2)
- **Síntoma:** La app y los textos del marco cargaban con normalidad desde `<tu-instancia-privada>.vercel.app`, pero ninguna foto nueva aparecía en pantalla.
- **Causa raíz:** `/api/media/[...key]` devolvía una redirección `302` hacia `*.r2.cloudflarestorage.com`, cuyas IPs bloquean periódicamente los operadores españoles durante jornadas de LaLiga (timeout TCP en puerto 443 desde casa).
- **Solución:** Se añadió `getObject` en `src/lib/r2.ts` (y `src/lib/dev-demo.ts`) y `/api/media/[...key]` hace streaming proxy directo desde Vercel (`200 OK` para fotos/miniaturas y `206 Partial Content` con rango acotado a 3,5 MB para vídeos), con `Cache-Control: private, max-age=31536000, immutable` para que el Service Worker las guarde una sola vez localmente y el marco no dependa jamás de conectar directo a IPs de Cloudflare R2 desde España.

## 11. Vídeos `.mov` / 4K de iPhone no reproducibles en marco Android (Realme 8i)
- **Síntoma:** Un vídeo grabado en iPhone (`video/quicktime`, `2160×3840` 4K, 46,7 MB) mostraba «No se pudo reproducir el vídeo» en el Realme 8i.
- **Causa raíz:** Doble incompatibilidad: (1) Android Chrome/WebView rechaza `Content-Type: video/quicktime` bajo `X-Content-Type-Options: nosniff`; (2) el decodificador hardware del MediaTek Helio G96 (Realme 8i) soporta como máximo **2K (1440p)** y no puede decodificar vídeo 4K (`2160×3840`).
- **Solución:** `/api/media/[...key]` normaliza `video/quicktime` a `video/mp4` en navegadores no Safari (manteniendo `video/quicktime` en Safari) para que los `.mov` en 1080p sí reproduzcan en Android, `VisorCuadro.tsx` informa claramente si el vídeo excede 4K o es `.mov` no compatible, y `FormularioMedia.tsx` avisa al emisor al seleccionar un `.mov` de iPhone para recomendar 1080p / «Más compatible» (MP4).

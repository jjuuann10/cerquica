# Cerquica — Especificación de Diseño

**Fecha:** 2026-12-13  
**Objetivo:** Marco digital táctil conectado por Wi-Fi como regalo de Navidad para la familia de Juan durante su Erasmus (+3.000 km). A simple vista parece un cuadro tradicional en casa, pero recibe fotos, vídeos con sonido y notas de texto en tiempo real desde el móvil de Juan, permite explorar la galería con gestos simples y ofrece un botón de *"❤️ Te echo de menos"* que avisa a Juan al instante.

---

## 1. Decisiones cerradas y alcance

### Hardware objetivo
- **Dispositivo elegido:** **Lenovo Tab M10 3ª Gen (TB328FU, 10,1" IPS Full HD `1920×1200`, USB-C, altavoces estéreo, Android 12+)** con **Modo Protección de Batería** nativo (limita la carga al 40–60 % para uso enchufado continuo).
- **Montaje físico:** marco de fotos estándar **21×30 cm** con fondo (~3 cm, p. ej. IKEA RÖDALM) + paspartú de cartulina recortado a medida + cable USB-C acodado de 90°.
- **Modo kiosko:** **Fully Kiosk Browser** apuntando a `/marco`.
- **Portabilidad:** la aplicación es 100 % web/PWA; si en el futuro se migra a una Raspberry Pi con Chromium en modo kiosko, el software funciona sin cambios.

### Preparación Open Source (desde el día 1)
- **Cero datos personales hardcodeados:** ningún nombre propio, ciudad, fecha o mensaje aparece fijo en el código. Todos salen de `frame_settings` (`sender_name`, `recipient_label`, `family_members`, `erasmus_city`, `home_city`, `welcome_letter`, `setup_completed`) o variables de entorno.
- **Asistente de configuración inicial (cuestionario en 4 pasos):** la primera vez que se abre `/enviar` (`setup_completed === false`), la PWA guía en 4 pantallas para configurar tu nombre, los miembros de tu familia, tu ciudad actual, la ciudad de casa, la fecha de vuelta opcional, la carta de estreno, el horario nocturno y el enlace/código de emparejamiento de la tablet.
- **Texto dinámico:** la etiqueta de regalo usa `${sender_name} os ha mandado algo` (por defecto `sender_name = 'Tu persona'`), las firmas de notas usan `— ${sender_name}` y las pantallas nunca exponen secretos ni datos privados.
- **Idioma v1 y documentación:** interfaz en español (código y textos limpios para internacionalizar después), licencia `LICENSE` (MIT), `.env.example` documentado y `README.md` con guía paso a paso para Vercel + Neon + Cloudflare R2 + tablet Android en modo kiosko.

### Alcance MVP (Navidad 2026)
- **Incluye:**
  - Vista Marco (`/marco`) a pantalla completa: carta de estreno navideña (releíble desde el menú), modo cuadro limpio (fotos y vídeos con pie de foto visible, notas tipo postal), fondo difuminado para fotos verticales, **pantalla de regalo acumulativa (*"Juan os ha mandado algo"*)** que retiene el marco hasta abrir y ver todas las novedades en orden, **postal de cuenta atrás intercalada periódicamente** en el propio slideshow, menú oculto por gesto `swipe up` con galería táctil por meses/tipo, **globo terráqueo interactivo 3D** con pines clicables, botón *"❤️ Te echo de menos"*, tiempo actual en la ciudad de Erasmus, modo fijo/rodando, modo noche y caché offline.
  - Vista Emisor (`/enviar`) PWA mobile-first: subida ultrarrápida de fotos (con compresión en cliente) y vídeos (directo a R2 con progreso), envío de notas tipo postal, **selector/autocompletado de ciudad** (con ubicaciones recientes) para situar cada recuerdo en el globo, historial con indicador de visto/pendiente, edición/borrado/fijado de recuerdos, panel de configuración del marco y recepción de avisos de *"❤️ Te echo de menos"*.
- **Fuera de alcance en v1 (YAGNI):**
  - Chat bidireccional o subida de fotos por parte de la familia.
  - Integraciones de música en directo (Spotify/ListenBrainz), hábitos, calendario de Adviento o lienzo de dibujo.
  - Múltiples marcos o múltiples cuentas de usuario.

---

## 2. Arquitectura general y stack técnico

| Capa | Tecnología elegida | Motivo |
| :--- | :--- | :--- |
| **Aplicación web / PWA** | **Next.js (App Router) + TypeScript + Tailwind CSS** | Una sola base de código para `/marco`, `/enviar` y `/api/*`, instalable como PWA. |
| **Hosting** | **Vercel** | Despliegue inmediato con HTTPS automático (requisito para PWA, Service Worker y Web Push). |
| **Base de datos** | **Neon (Postgres)** + **Drizzle ORM** (`@neondatabase/serverless`) | Postgres serverless gratuito con esquema tipado y migraciones versionadas. |
| **Almacenamiento multimedia** | **Cloudflare R2** (`@aws-sdk/client-s3` + presigned URLs) | 10 GB gratis + **0 € de egress** (crítico para fotos, vídeos y sincronización continua). |
| **Validación** | **Zod** | Validación estricta de todos los payloads de API y variables de entorno. |
| **Tiempo y geocodificación** | **Open-Meteo** (Forecast + Geocoding, sin clave) | Consulta ligera de tiempo (cacheada 30 min) y autocompletado de ciudades para el globo. |
| **Globo terráqueo 3D** | **`d3-geo` (`geoOrthographic`) + `topojson-client` + `world-atlas` (`countries-110m`) sobre `<canvas>` 2D** | ~50 KB, **100 % offline**, 60 fps en tablets de 3 GB RAM sin fugas de contexto WebGL, estética de atlas cálido acorde al marco. |
| **Notificaciones al emisor** | **Web Push nativo (VAPID)** | Aviso inmediato en la PWA cuando pulsan *"❤️ Te echo de menos"* (con aviso de ayuda para instalar la PWA en iOS). |
| **Pruebas** | **Vitest** | Tests unitarios de lógica de dominio y tests de rutas API. |

### Mapa de módulos del proyecto

```text
src/
├── app/
│   ├── layout.tsx                  # Fuentes autoalojadas (Fraunces + Plus Jakarta Sans), metadata PWA
│   ├── manifest.ts                 # Web App Manifest (PWA)
│   ├── page.tsx                    # Redirección según sesión (marco → /marco, emisor → /enviar)
│   ├── marco/
│   │   ├── page.tsx                # Vista Marco (Server shell + cliente kiosko)
│   │   └── components/             # CartaEstreno, RegaloPendiente, VisorCuadro, PostalCuentaAtras, ControlesMarco, GaleriaMarco, GloboInteractivo, ModoNoche
│   ├── enviar/
│   │   ├── page.tsx                # Vista Emisor (3 pestañas: Subir, Nota, Marco)
│   │   ├── login/page.tsx          # Acceso con contraseña maestra de Juan
│   │   └── components/             # FormularioMedia, FormularioNota, SelectorUbicacion, PanelMarco, HistorialRecuerdos
│   └── api/
│       ├── auth/
│       │   ├── login/route.ts      # POST login emisor
│       │   ├── logout/route.ts     # POST logout emisor
│       │   └── pair/route.ts       # POST/GET emparejamiento inicial del marco
│       ├── frame/
│       │   ├── state/route.ts      # GET estado completo del marco + actualiza last_seen_frame_at
│       │   ├── seen/route.ts       # POST marca recuerdo como visto
│       │   ├── welcome-open/route.ts # POST marca carta de estreno abierta
│       │   ├── pin/route.ts        # POST alterna modo fija/rodando desde el marco
│       │   ├── reactions/route.ts  # POST registra ❤️ y dispara aviso a Juan
│       │   └── weather/route.ts    # GET tiempo en ciudad de Erasmus (Open-Meteo cacheado 30 min)
│       └── sender/
│           ├── upload-url/route.ts # POST genera Presigned PUT URLs en R2 (media + thumb)
│           ├── memories/route.ts   # GET listado + POST crear recuerdo (actualiza sync/version.json)
│           ├── memories/[id]/route.ts # PATCH editar pie/ubicación + DELETE (borra DB y objetos R2)
│           ├── geocode/route.ts    # GET autocompletado de ciudades (Open-Meteo Geocoding)
│           ├── settings/route.ts   # GET/PATCH configuración del marco y reinicio de carta
│           ├── reactions/route.ts  # GET historial reciente de ❤️
│           └── push/route.ts       # POST/DELETE suscripción Web Push
├── db/
│   ├── index.ts                    # Cliente Neon + Drizzle
│   ├── schema.ts                   # Tablas: memories, reactions, frame_settings, push_subscriptions
│   └── migrations/                 # Migraciones SQL generadas por drizzle-kit
├── lib/
│   ├── auth.ts                     # Firma/verificación HMAC-SHA256 de cookies, timingSafeEqual
│   ├── r2.ts                       # Cliente S3 para R2, presigned URLs, borrado, publishSyncVersion
│   ├── notifications.ts            # Envío Web Push (web-push) + Telegram Bot + throttle 60 s
│   ├── weather.ts                  # Cliente Open-Meteo (tiempo + geocoding) y mapeo WMO a español
│   ├── frame-logic.ts              # Lógica pura: siguiente recuerdo, prioridad no vistos, nota al despertar, modo noche, cuenta atrás
│   ├── globe-logic.ts              # Lógica pura: agrupación de recuerdos por lugar/coordenadas y distancia desde casa
│   ├── media-client.ts             # Compresión de fotos + extracción de thumbnail de vídeo en navegador
│   └── offline-store.ts            # Persistencia IndexedDB de metadatos para modo offline
public/
├── sw.js                           # Service Worker: caché de fotos/vídeos R2 y shell de /marco
└── icons/                          # Iconos PWA 192x192 y 512x512
```

---

## 3. Seguridad y sesiones

No existe registro de usuarios ni OAuth: solo hay **un emisor (Juan)** y **un marco físico**.

1. **Sesión de emisor (`cerquica_sender`):**
   - Verificada en `/api/auth/login` frente a `SENDER_PASSWORD` (comparación en tiempo constante con hash SHA-256).
   - Emite cookie `HttpOnly`, `Secure` (en producción), `SameSite=Lax`, firmada con HMAC-SHA256 usando `SESSION_SECRET`, con validez de **90 días**.
   - Middleware/guard en todas las rutas `/api/sender/*` y `/enviar` (excepto `/enviar/login`).

2. **Sesión del marco (`cerquica_frame`):**
   - Emparejamiento inicial de un solo paso al configurar la tablet: abrir `https://<dominio>/api/auth/pair?pair=<FRAME_PAIR_SECRET>` (o acceder a `/marco?pair=<FRAME_PAIR_SECRET>`, donde el middleware redirige a `/api/auth/pair` para fijar la cookie, ya que un Server Component no puede escribir cookies directamente). Si se entra a `/marco` sin sesión, se muestra una pantalla amable *"Marco sin vincular"* con campo para introducir el código (`POST /api/auth/pair`).
   - El endpoint `/api/auth/pair` valida `FRAME_PAIR_SECRET` con `crypto.timingSafeEqual`, fija la cookie `cerquica_frame` (`HttpOnly`, `Secure`, `SameSite=Lax`, validez **365 días**) y redirige a `/marco` sin el secreto en la URL.
   - Las rutas `/api/frame/*` aceptan `cerquica_frame` o `cerquica_sender` (así Juan puede previsualizar `/marco` desde su portátil/móvil).

3. **Acceso a medios en Cloudflare R2:**
   - El bucket R2 se expone en modo solo lectura mediante dominio público (`R2_PUBLIC_URL`) con claves basadas en UUID no predecibles (`media/<uuid>.<ext>`, `thumbs/<uuid>.jpg`).
   - Las escrituras solo son posibles mediante Presigned PUT URLs emitidas exclusivamente por `/api/sender/upload-url` (caducidad: 10 minutos, restringidas a `Content-Type` y tamaño permitido).
   - CORS del bucket R2 configurado para permitir `PUT` desde el origen de la app y `GET` para lectura y caché del Service Worker.

---

## 4. Flujos de datos críticos

### 4.1 Subida de fotos, vídeos y notas (sin pasar archivos por Vercel)
Vercel limita el cuerpo de las peticiones de API (~4,5 MB), por lo que los binarios van siempre directos del navegador a R2:

1. **Preparación en cliente (`/enviar`):**
   - **Foto:** se redimensiona en `<canvas>` a máximo `1920 px` en su lado largo (`image/webp` con fallback `image/jpeg`, calidad `0.85`, peso típico 200–450 KB) y se genera miniatura de `480 px` (`image/jpeg`, ~35 KB). Se leen `width` y `height` finales.
   - **Vídeo:** se valida MIME (`video/mp4`, `video/webm`, `video/quicktime`) y tamaño máximo (**100 MB**). Se intenta extraer un fotograma del segundo `0.5` en `<canvas>` (`480 px` JPEG) como `thumb_key` y leer `duration_sec`; si el códec del navegador móvil no permite extraer frame, `thumb_key` queda `null` y la galería muestra una tarjeta elegante de vídeo.
   - **Nota:** no requiere subida a R2; salta directo al paso 4.
2. **Solicitud de firma:** `POST /api/sender/upload-url` valida tipo, extensión y tamaño, y devuelve URLs prefirmadas (`uploadUrl`, `key`, y opcionalmente `thumbUploadUrl`, `thumbKey`).
3. **Subida directa a R2:** cliente sube con `XMLHttpRequest` (`PUT`) mostrando porcentaje de progreso real.
4. **Registro y publicación:** `POST /api/sender/memories` inserta el registro en `memories`, incrementa `frame_settings.sync_version` dentro de una transacción y sobrescribe `sync/version.json` en R2 con:
   ```json
   { "version": 42, "latestMemoryId": "uuid", "updatedAt": "2026-12-25T10:15:00Z" }
   ```
   con cabecera `Cache-Control: no-store`.

### 4.2 Sincronización en tiempo real manteniendo Neon en 0 €/mes
Para no agotar las horas de cómputo gratuitas de Neon manteniendo la BD despierta 24/7:

1. Durante el horario activo, `/marco` consulta `GET ${NEXT_PUBLIC_R2_PUBLIC_URL}/sync/version.json?t=<timestamp>` cada **25 segundos** (coste **0 €** de egress en R2 y **0 segundos** de cómputo en Neon).
2. Al arrancar `/marco` o únicamente cuando `version` cambia respecto a la versión guardada localmente, `/marco` llama a `GET /api/frame/state`.
3. `/api/frame/state` lee `frame_settings` y `memories` de Neon, actualiza `last_seen_frame_at = NOW()` y devuelve el estado actualizado.
4. De este modo Neon permanece suspendido (*scale-to-zero*) >98 % del día, pero cualquier foto, vídeo o nota nueva aparece en casa en menos de 30 segundos.

### 4.3 Reacción *"❤️ Te echo de menos"*
1. Al pulsar ❤️ en `/marco` (o doble toque en una foto), el marco envía `POST /api/frame/reactions` con `{ kind: "miss_you" | "heart", memoryId? }`.
2. El servidor guarda el registro en `reactions`.
3. Si han pasado al menos **60 segundos** desde la última notificación enviada (evitando spam si alguien pulsa varias veces seguidas), dispara en paralelo:
   - **Web Push** a todas las suscripciones activas en `push_subscriptions` (eliminando automáticamente las que respondan `404`/`410`).
   - **Telegram Bot** (`sendMessage`) si `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` están definidos.

---

## 5. Experiencia de usuario y lenguaje visual

### Identidad visual ("Postal cálida", no dashboard)
- **Tipografías autoalojadas (`next/font/google` compilado en build):**
  - `Fraunces` (serif cálida, cursiva para citas/dedicatorias y títulos de postal).
  - `Plus Jakarta Sans` (interfaz, fechas y botones muy legibles a distancia).
- **Paleta:**
  - Fondo de cuadro: carbón cálido `#161211`.
  - Papel de postal / carta: crema `#FBF6EE` con borde suave `#E7DBC8`.
  - Tinta principal sobre papel: ciruela-café `#3B2A2E`; tinta secundaria `#7A6569`.
  - Acento emotivo (corazón, sello nuevo): terracota rosado `#C8636B`.
- **Áreas táctiles:** todos los botones del marco tienen un tamaño mínimo de `56×56 px` para que cualquier miembro de la familia los pulse sin esfuerzo.

### 5.1 Vista Marco (`/marco`)

1. **Carta de estreno (primera apertura) y estado habitual (Modo Cuadro limpio):**
   - **Primera apertura (regalo de Navidad):** mientras `welcome_opened_at === null`, la pantalla muestra un sobre navideño cálido (*"Para casa, con cariño — Toca para abrir"*). Al tocarlo se despliega tu carta (`welcome_letter`) y al pulsar *"Entrar a Cerquica"* se registra `welcome_opened_at`. *(En `/enviar` tienes el botón "Reiniciar carta de estreno" para probarla y dejarla cerrada de nuevo antes de envolver el regalo).*
   - **A partir de entonces (estado habitual):** al arrancar o estar en reposo, `/marco` entra directamente en **Modo Cuadro** pasando fotos, vídeos y notas a pantalla completa, **sin menús, botones ni barras visibles**.
   - **Releer la carta cuando quieran:** la carta queda siempre guardada y accesible desde el botón **✉️ Carta** dentro del menú (`swipe up`) para que tu familia pueda volver a leerla tantas veces como quiera.

2. **Modo Cuadro (estado de reposo):**
   - Ocupa el 100 % de la pantalla sin barras ni botones fijos.
   - **Fotos horizontales:** encuadre completo con ligera transición *crossfade* (`700 ms`) cada `slideshow_interval_sec` segundos (por defecto 25 s).
   - **Fotos verticales:** centradas a tamaño completo sobre una copia muy desenfocada y oscurecida de la misma foto (sin franjas negras).
   - **Pie de foto siempre visible (en fotos y vídeos):** siempre que un recuerdo tenga `caption` (pie de foto corto) y/o `location`, el texto aparece directamente sobre la imagen o vídeo en la **esquina inferior derecha** (alineado a la derecha, tipografía blanca cálida sin recuadro ni tarjeta), sobre un **difuminado oscuro muy suave en esa esquina** (`radial-gradient`) que garantiza lectura perfecta sin tapar la foto. Si no lleva texto ni ubicación, la imagen se muestra completamente limpia.
   - **Vídeos:** en reposo se muestran reproduciéndose **silenciados en bucle** con un pequeño icono discreto de altavoz en la esquina (y su pie de foto si tiene). Un toque sobre el vídeo lo reinicia desde `0:00` **con sonido completo** y pausa el avance automático hasta que termina.
   - **Notas de texto puras:** postal grande en papel crema centrada sobre fondo cálido, con fecha, ubicación opcional y firma *"— Juan"*.
   - **Cuenta atrás periódica en el propio cuadro (sin abrir el menú):** si `return_date` está configurada y es hoy o futura, cada **5 recuerdos** del slideshow se intercala automáticamente durante `12 s` una postal cálida de pantalla completa con los días que faltan para volver (*"Faltan X días para volver a casa"* / *"¡Hoy vuelvo a casa!"*) y la ciudad del Erasmus.

3. **Cola acumulativa de regalos (*"Juan os ha mandado algo"*):**
   - Siempre que existan uno o más recuerdos con `seen_at === null` (fuera del horario nocturno y una vez abierta la carta de estreno), el marco **interrumpe el Modo Cuadro normal y bloquea la vuelta al slideshow hasta que se hayan visto todos**.
   - **Pantalla de regalo cerrado:** muestra una ilustración cálida de paquete/regalo con lazo y una etiqueta destacada que dice **"Juan os ha mandado algo"** (con un indicador debajo cuando se acumulan varios, p. ej. *"3 recuerdos nuevos por abrir"*).
   - **Apertura uno a uno en orden cronológico (FIFO):** al tocar el regalo, se abre el primer recuerdo pendiente (en el orden exacto en que Juan los envió, para respetar secuencias tipo foto + explicación + vídeo). Si es vídeo, se reproduce directamente **con sonido**.
   - **Avance obligatorio de la cola:** cada recuerdo abierto muestra un botón grande y claro abajo (**"Abrir siguiente (quedan X)"** o, si es el último, **"¡Todo visto! Volver al marco"**). Al pulsarlo, marca ese recuerdo como visto (`POST /api/frame/seen`).
   - **Acumulación en vivo:** si Juan manda otra foto, vídeo o nota mientras hay regalos sin abrir, se añade al final de la cola y actualiza el contador. El marco **solo vuelve al Modo Cuadro normal cuando `unreadCount === 0`**.
   - **Envíos nocturnos ("al despertar"):** lo que Juan mande durante el horario nocturno (o marcado con `for_morning = true`) espera en silencio mientras la pantalla duerme y recibe a la familia por la mañana como pantalla de regalo (*"Buenos días · Juan os ha mandado algo"*).

4. **Gesto específico para abrir el menú (`swipe up`):**
   - **Abrir el menú:** **deslizar hacia arriba** (`swipe up`, recorrido ≥ 60 px en vertical) abre el cajón/menú de Cerquica por encima del cuadro.
   - **Cerrar el menú:** deslizar hacia abajo (`swipe down`), tocar fuera del menú o esperar **12 segundos** de inactividad devuelve el marco al estado limpio de cuadro.
   - **Pista discreta anti-olvido:** si alguien hace un toque simple sobre una foto (sin deslizar), aparece durante 2,5 s una pista muy tenue abajo (*"Desliza hacia arriba para abrir el menú"*) sin abrir nada ni tapar la foto.
   - **Otros gestos en Modo Cuadro:** deslizar izquierda/derecha cambia al recuerdo anterior o siguiente; doble toque en la foto lanza un ❤️ rápido.
   - **Contenido del menú desplegado:**
     - **Franja superior discreta:** cuenta atrás *"Faltan X días para volver a casa"* (solo si `return_date` es futura; el día 0 dice *"¡Hoy vuelvo a casa!"*) + píldora del tiempo en la ciudad de Erasmus (`icono · 4 °C · Cracovia`).
     - **Botones grandes (mín. `56 px`):**
       - **❤️ Te echo de menos** (animación de corazones suaves + confirmación *"Aviso enviado a Juan"*).
       - **🌍 Mapa** (abre el globo terráqueo interactivo).
       - **🖼️ Galería** (abre la rejilla por meses y filtros).
       - **✉️ Carta** (vuelve a abrir tu carta de estreno navideña cuando quieran releerla).
       - **📌 Fijar esta foto / Seguir pasando** (cambia `album_mode` entre `pinned` y `slideshow`).
       - **🔊 Escuchar / Silenciar** (solo cuando el recuerdo actual es vídeo).

5. **Globo terráqueo interactivo (`GloboInteractivo`):**
   - **Estética de atlas de papel cálido (100 % offline):** renderizado en `<canvas>` 2D con `d3-geo` (`geoOrthographic`) + `world-atlas` empaquetado localmente (sin WebGL, 60 fps fluidos en la Lenovo de 3 GB RAM y cero dependencia de mapas externos).
   - **Interacción táctil directa:**
     - Arrastrar con un dedo gira la esfera en 360° con inercia suave.
     - Pellizco (pinch-to-zoom) y botones grandes **`+` / `−` / `Europa`** para acercar y alejar cómodamente.
   - **Marcadores y rutas:**
     - Cada lugar donde Juan tiene recuerdos aparece como un **puntito luminoso terracota** con contador discreto (agrupando recuerdos cercanos a <15 km).
     - Si está configurada la ciudad de casa (`home_city`), aparece un puntito dorado de *"Casa"* unido mediante **arcos punteados suaves** a los destinos visitados.
   - **Ver recuerdos de un sitio:**
     - Al pulsar un puntito en el globo (o elegir una ciudad en la **tira lateral/inferior de destinos** — que además hace girar el globo suavemente hasta ese sitio), se abre un panel con todas las fotos, vídeos con sonido y notas de ese lugar (p. ej. *"Praga · 8 recuerdos · a 2.150 km de casa"*). Tocar cualquiera lo abre a pantalla completa.

6. **Galería táctil:**
   - Agrupada por mes (*"Diciembre 2026"*, *"Enero 2027"*…) en rejilla limpia de 3–4 columnas.
   - Filtros grandes arriba: `Todo`, `Fotos`, `Vídeos`, `Notas`.
   - Tocar cualquier tarjeta cierra la galería y abre ese recuerdo en el visor.

7. **Modo noche:**
   - Entre `night_start` y `night_end` (evaluado siempre en zona `Europe/Madrid`), la vista pasa a pantalla negra casi apagada (`#050404`) pausando vídeos y polling frecuente; un toque muestra la hora con brillo muy bajo durante 5 s. En paralelo, Fully Kiosk Browser apaga físicamente la retroiluminación de la tablet en ese horario.

### 5.2 Vista Emisor (`/enviar`)
Diseñada *mobile-first* con 3 pestañas fijas abajo:

1. **Subir (Foto / Vídeo):**
   - Selector nativo del carrete (imagen o vídeo), previsualización inmediata, campo de pie de foto (máx. 280 caracteres) y **selector de ubicación** con autocompletado de ciudades (`/api/sender/geocode`) + chips de las **últimas ubicaciones usadas** (guarda `location`, `location_lat` y `location_lon` para que el recuerdo aparezca automáticamente en el globo).
   - Botón grande *"Enviar al marco"* con barra de progreso real (subida a R2 + guardado) y confirmación visual.
2. **Nota:**
   - Tarjeta tipo postal para escribir un mensaje (máx. 600 caracteres), con el mismo selector opcional de ubicación para el globo.
   - Interruptor *"Mostrar al despertar"* (se pre-activa automáticamente si en España es horario nocturno).
3. **Marco (Historial + Control):**
   - **Estado en vivo:** última conexión del marco (*"En línea · visto hace 2 min"*), si ya abrieron la carta de estreno, y los últimos avisos de *"❤️ Te echo de menos"* recibidos.
   - **Historial de recuerdos:** lista cronológica con insignia `Visto` / `Pendiente`, acciones para editar pie de foto/ubicación, fijar en el marco o eliminar (con confirmación; borra también los archivos en R2).
   - **Ajustes del marco:** fecha de vuelta a casa, ciudad del Erasmus y **ciudad de casa** (ambas resuelven automáticamente sus coordenadas en servidor mediante Open-Meteo Geocoding al guardar), intervalo del slideshow, horario nocturno, editor de carta de estreno + botón *"Reiniciar carta"*, y botón *"Activar notificaciones en este móvil"* (Web Push).

---

## 6. Modelo de datos (Neon Postgres)

```sql
CREATE TABLE memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('photo', 'video', 'note')),
  caption TEXT,
  location TEXT,
  location_lat DOUBLE PRECISION,
  location_lon DOUBLE PRECISION,
  media_key TEXT,
  thumb_key TEXT,
  mime_type TEXT,
  width INTEGER,
  height INTEGER,
  duration_sec INTEGER,
  for_morning BOOLEAN NOT NULL DEFAULT FALSE,
  seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT media_key_required_for_media CHECK (
    (type = 'note' AND media_key IS NULL) OR
    (type IN ('photo', 'video') AND media_key IS NOT NULL)
  )
);

CREATE INDEX idx_memories_created_at ON memories (created_at DESC);
CREATE INDEX idx_memories_unseen ON memories (created_at ASC) WHERE seen_at IS NULL;

CREATE TABLE reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id UUID REFERENCES memories(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('miss_you', 'heart')),
  from_member TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reactions_created_at ON reactions (created_at DESC);

CREATE TABLE frame_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sender_name TEXT NOT NULL DEFAULT 'Tu persona',
  recipient_label TEXT NOT NULL DEFAULT 'casa',
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  setup_completed BOOLEAN NOT NULL DEFAULT FALSE,
  album_mode TEXT NOT NULL DEFAULT 'slideshow' CHECK (album_mode IN ('slideshow', 'pinned')),
  pinned_memory_id UUID REFERENCES memories(id) ON DELETE SET NULL,
  slideshow_interval_sec INTEGER NOT NULL DEFAULT 25 CHECK (slideshow_interval_sec BETWEEN 8 AND 600),
  return_date DATE,
  erasmus_city TEXT NOT NULL DEFAULT 'Erasmus',
  erasmus_lat DOUBLE PRECISION,
  erasmus_lon DOUBLE PRECISION,
  home_city TEXT,
  home_lat DOUBLE PRECISION,
  home_lon DOUBLE PRECISION,
  night_start TEXT NOT NULL DEFAULT '23:00',
  night_end TEXT NOT NULL DEFAULT '08:00',
  welcome_letter TEXT NOT NULL DEFAULT 'A partir de hoy, esta es vuestra ventana a mi Erasmus. Cada vez que miréis el marco, estaré un poco más cerquica.',
  welcome_opened_at TIMESTAMPTZ,
  last_seen_frame_at TIMESTAMPTZ,
  last_push_sent_at TIMESTAMPTZ,
  sync_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 7. Caché offline, resiliencia y manejo de errores

### Estrategia offline en `/marco`
1. **Service Worker (`public/sw.js`):**
   - `cerquica-shell-v1`: cachea assets estáticos de la app y fuentes para que `/marco` cargue incluso tras un reinicio sin internet.
   - `cerquica-photos-v1`: *Cache-First* para fotos y miniaturas de R2 (`/media/*` imagen y `/thumbs/*`, respuestas `200 OK`), con límite LRU de **250 objetos**. Una foto solo se descarga de red una vez.
   - **Vídeos (streaming Range `206` sin romper Cache API):** los vídeos se sirven directamente desde R2 con `Cache-Control: public, max-age=31536000, immutable` para aprovechar la caché HTTP nativa de Chromium y las peticiones `Range` (`206 Partial Content`) sin interferencias del Service Worker. Si el marco está sin Wi-Fi, el slideshow salta los vídeos no disponibles en red (o muestra su miniatura cacheada `thumb_key` con nota discreta *"Disponible con Wi-Fi"* en galería) mientras sigue pasando todas las fotos y notas con total normalidad.
   - `sync/version.json` y `/api/*`: siempre *Network-Only* (nunca cacheados por el Service Worker).
   - Solo las mutaciones originadas por el emisor (`/api/sender/*`) incrementan `sync_version` y publican `sync/version.json`; los acuses del propio marco (`/api/frame/seen`, `/api/frame/welcome-open`, `/api/frame/pin`) actualizan Neon y el estado local sin provocar una re-descarga redundante.
2. **Metadatos en `IndexedDB` (`src/lib/offline-store.ts`):**
   - Cada respuesta válida de `/api/frame/state` se guarda en `IndexedDB`.
   - Si el Wi-Fi de casa cae, `/marco` arranca y continúa el slideshow y la galería con los datos locales sin mostrar pantallas de error. Solo muestra un indicador discreto *"Sin Wi-Fi"* dentro de la barra de controles oculta y reintenta con *backoff* exponencial (25 s → 60 s → 2 min → 5 min máx.).

### Resiliencia y errores controlados
- **`ErrorBoundary` autorrecuperable en `/marco`:** captura cualquier excepción inesperada de renderizado, muestra una pantalla cálida *"Reajustando el marco…"* y ejecuta `window.location.reload()` tras 10 segundos.
- **Fallo parcial de subida en `/enviar`:** si falla la subida a R2 o el `POST /api/sender/memories`, el formulario conserva el texto/archivo seleccionado y ofrece reintentar con mensaje claro en español.
- **Borrado limpio:** `DELETE /api/sender/memories/[id]` intenta borrar `media_key` y `thumb_key` en R2 (registrando aviso si falla en R2 sin bloquear el borrado en BD), limpia `pinned_memory_id` si estaba fijado, incrementa `sync_version` y actualiza `sync/version.json`.
- **Fallo de Open-Meteo:** `/api/frame/weather` tiene timeout de `4 s` y caché en memoria de `30 min`; si falla, devuelve `{ weather: null }` con HTTP 200 y la píldora simplemente no se pinta.
- **Variables de entorno requeridas:**
  - `DATABASE_URL` (Neon Postgres pooled)
  - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`, `NEXT_PUBLIC_R2_PUBLIC_URL`
  - `SESSION_SECRET`, `SENDER_PASSWORD`, `FRAME_PAIR_SECRET`
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  - Opcionales: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`

---

## 8. Estrategia de pruebas y verificación

### Pruebas automatizadas (`vitest`)
1. **Lógica pura del marco (`src/lib/frame-logic.test.ts`):**
   - Máquina de estados de pantalla del marco: prioridad de `welcome_opened_at === null` → modo noche → **cola acumulativa de regalos** (`seen_at === null` en orden FIFO, bloqueando la vuelta al modo normal hasta que la cola queda vacía) → modo fijo (`pinned`) → slideshow circular con **intercalación de la postal de cuenta atrás cada 5 recuerdos**.
   - Evaluación de horario nocturno en `Europe/Madrid` (incluyendo cruce de medianoche `23:00` → `08:00` y horarios dentro del mismo día).
   - Cálculo de días restantes para `return_date` (futuro, hoy, pasado, `null`).
2. **Autenticación y seguridad (`src/lib/auth.test.ts`):**
   - Firma y verificación HMAC-SHA256 de cookies, rechazo de firmas manipuladas y tokens expirados, comparación segura de `FRAME_PAIR_SECRET` y `SENDER_PASSWORD`.
3. **Globo terráqueo (`src/lib/globe-logic.test.ts`):**
   - Agrupación de recuerdos con coordenadas en pines por ciudad/proximidad (<15 km), exclusión limpia de recuerdos sin coordenadas y cálculo de distancia en km desde `home_lat`/`home_lon` (fórmula de Haversine).
4. **Tiempo y geocodificación (`src/lib/weather.test.ts`):**
   - Transformación de respuesta real de Open-Meteo a icono y descripción en español, parseo de resultados de geocodificación y manejo de timeout/error devolviendo `null`.
5. **Rutas API (`src/app/api/**/*.test.ts`):**
   - Emparejamiento (`/api/auth/pair`), login (`/api/auth/login`), protección de endpoints sin cookie (`401`).
   - Creación/edición/borrado de recuerdos verificando validación Zod (incluidas coordenadas opcionales), incremento de `sync_version` y publicación de `sync/version.json` (con R2 mockeado).
   - Reacciones (`/api/frame/reactions`) verificando guardado y throttle de 60 s en notificaciones.

### Verificación manual previa a Navidad
1. Subir desde el móvil: 1 foto horizontal con pie de foto, 1 foto vertical, 1 vídeo con sonido y 1 nota, asignándoles al menos 2 ubicaciones distintas desde el autocompletado.
2. Confirmar que el marco (tablet Lenovo) detecta las novedades en <30 s, cambia automáticamente a la pantalla de regalo **"Juan os ha mandado algo"** con el contador acumulado (4 recuerdos), y **no vuelve al Modo Cuadro normal** hasta abrirlos y confirmarlos todos en orden.
3. Comprobar en Modo Cuadro: pie de foto visible sobre fotos/vídeos, fondo difuminado en foto vertical, intercalación periódica de la postal de cuenta atrás sin tocar nada, menú mediante `swipe up`, navegación en galería, releer la carta y **globo terráqueo interactivo** (girar con el dedo, hacer zoom, pulsar un puntito y abrir las fotos/vídeos de esa ciudad).
4. Desconectar el Wi-Fi de la tablet y confirmar que el slideshow, las fotos y el globo terráqueo siguen funcionando sin errores.
5. Pulsar *"❤️ Te echo de menos"* en la tablet y comprobar que llega la notificación al móvil de Juan.
6. Pulsar *"Reiniciar carta de estreno"* desde `/enviar` para dejar el sobre navideño listo antes de envolver el marco.

---

## 9. Guía de puesta a punto de la Lenovo Tab M10 3ª Gen

1. **Ajustes de Android (Lenovo):**
   - Conectar al Wi-Fi definitivo de casa de tus padres (o crearlo igual para las pruebas).
   - **Ajustes → Batería → Modo de protección de batería:** activar (mantiene la carga entre 40 % y 60 % al estar enchufada).
   - Desactivar notificaciones de todas las apps y el sonido de notificaciones del sistema (dejar solo volumen multimedia para los vídeos de Cerquica).
   - Fijar rotación en horizontal (o vertical según cómo pongas el marco) y brillo en ~65–75 % (sin brillo automático errático si el marco tapa el sensor).
2. **Fully Kiosk Browser (Play Store):**
   - *Start URL:* `https://<tu-dominio-vercel>/marco?pair=<FRAME_PAIR_SECRET>` (tras el primer arranque, cambiar Start URL a `https://<tu-dominio-vercel>/marco`).
   - Activar: *Fullscreen Mode*, *Keep Screen On*, *Launch on Boot*, *Auto Reload on Idle/Network Reconnect* y desactivar barra de estado/navegación.
   - Configurar horario de apagado/encendido de pantalla (*Sleep Schedule*: `23:00`–`08:00`) y definir un PIN de salida propio para que tus padres no salgan de la app por accidente.
3. **Montaje físico:**
   - Marco **21×30 cm** con fondo (~3 cm), quitar el cristal para no interferir con el táctil capacitivo.
   - Recortar paspartú de cartulina cubriendo los bordes negros de la tablet (`24,0 × 15,9 cm` exterior; ventana interior ajustada al área visible de 10,1").
   - Conectar cable **USB-C acodado de 90°** hacia la trasera del marco y cerrar.

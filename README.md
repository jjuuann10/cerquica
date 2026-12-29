<div align="center">
  <img src="./public/brand/cerquica-isotipo.svg" alt="Cerquica" width="92" height="92" />
  <h1>Cerquica</h1>
  <p>
    <strong>Marco digital conectado Open Source (PWA) para sentir a tu familia un poquito más <em>cerquica</em>.</strong>
  </p>
  <p>
    <em>Open-source, self-hostable PWA digital photo frame (~0 €/month) built with Next.js, Neon Postgres, and Cloudflare R2. Turn an inexpensive Android tablet or phone inside a real photo frame into a private living window for photos, videos with sound, postcards, and an offline 3D travel globe.</em>
  </p>

  <p>
    <a href="https://cerquica.vercel.app"><img src="https://img.shields.io/badge/Landing-cerquica.vercel.app-c8636b?style=flat-square" alt="Landing" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-d4a359?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Next.js-15-161211?style=flat-square&logo=next.js&logoColor=fbf6ee" alt="Next.js 15" />
    <img src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Cost-~0%20%E2%82%AC%2Fmes-2e6f40?style=flat-square" alt="Cost ~0 EUR/month" />
  </p>
</div>

<br />

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/images/marco-cuadro.jpg" alt="Cerquica en modo cuadro limpio" /><br />
      <sub><strong>Modo Cuadro limpio</strong> · Foto a sangre con pie editorial</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/marco-mapa-3d.jpg" alt="Globo terráqueo 3D interactivo offline" /><br />
      <sub><strong>Globo 3D offline</strong> · Arcos desde casa y recuerdos por ciudad</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/marco-tapo-diy.jpg" alt="Montaje DIY con móvil reciclado y enchufe Tapo P100" /><br />
      <sub><strong>Montaje DIY 24/7</strong> · Dispositivo reciclado + Tapo P100</sub>
    </td>
  </tr>
</table>

---

## ✨ Qué hace a Cerquica especial

- **Modo Cuadro 100 % limpio (`/marco`):** en reposo parece una fotografía tradicional enmarcada, sin botones ni barras encima, con transiciones suaves, fondo difuminado para fotos verticales y pies de foto editoriales con ubicación y fecha.
- **Ritual acumulativo de regalos:** cada foto, vídeo o postal nueva bloquea el marco en una pantalla de regalo (*«[Tu nombre] os ha mandado algo»*) hasta que abran y disfruten todas las novedades en orden cronológico (FIFO).
- **Carta de estreno interactiva:** un sobre postal en la primera apertura que queda guardado para releerlo en cualquier momento.
- **Cuenta atrás automática:** intercala cada pocos recuerdos una postal de papel algodón con los días que faltan para volver a casa.
- **Menú táctil oculto (`swipe up`):** pensado para que padres y abuelos no puedan perderse nunca:
  - **Galería por meses y resúmenes automáticos** (películas generadas por viajes y meses).
  - **Globo terráqueo interactivo 3D (100 % offline)** renderizado en `<canvas>` 2D (`~50 KB`, sin WebGL ni APIs de pago), con arcos desde casa y zoom profundo por ciudad.
  - **Clima en tiempo real** de tu ciudad vía Open-Meteo (sin API key).
  - **Botón «❤️ Te echo de menos»** con selector por familiar que envía notificaciones Web Push instantáneas a tu móvil.
- **PWA Emisor móvil (`/enviar`) y Hogares compartidos (N:M):**
  - Cuestionario inicial en 4 pasos para configurar nombres, ciudades, fecha de vuelta y carta sin tocar código.
  - Subida múltiple con lectura automática de EXIF (fecha y GPS), transcodificación cliente de vídeos a 1080p H.264 MP4 mediante WebCodecs y copia de seguridad `.zip` en el navegador.
  - Soporte para múltiples marcos/hogares, invitaciones privadas (`/unirse`), roles `owner`/`member` y almacenamiento **BYO-R2** cifrado en reposo (AES-256-GCM).
- **Coste ~0 €/mes y offline real:** el marco consulta cambios mediante un pequeño `sync/<frameId>/version.json` en Cloudflare R2 con **0 consultas a Neon Postgres** (Neon duerme >98 % del día). Service Worker + IndexedDB cachean hasta 250 fotos en local.
- **App auxiliar Android opcional (`android-guard/`):** proyecto Kotlin + Jetpack Compose (**Cerquica Guard**) para mantener la batería entre `30 %` y `60 %` las 24 h mediante un enchufe inteligente **Tapo P100** en red local (protocolo KLAP v2/v1, sin nube ni root).

---

## 🏗️ Arquitectura y Stack (~0 €/mes)

| Capa | Tecnología | Rol |
| :--- | :--- | :--- |
| **Frontend & API** | Next.js 15 (App Router, React 19, TypeScript, Tailwind CSS v4) | PWA `/marco`, `/enviar`, `/unirse` y endpoints REST desplegados en Vercel |
| **Base de datos** | Neon Postgres + Drizzle ORM | Usuarios, hogares, recuerdos, reacciones y suscripciones Web Push |
| **Multimedia** | Cloudflare R2 (100 % privado) | Fotos, miniaturas, vídeos y `version.json` (10 GB gratis + 0 € egress) |
| **Entrega anti-bloqueos** | Proxy autenticado `/api/media/[...key]` + subida fragmentada | Streaming con soporte `Range` (`206`) y subidas en bloques de 3 MB inmunes a bloqueos ISP a IPs de Cloudflare |
| **Globo 3D y Clima** | `d3-geo` + `world-atlas` + Open-Meteo / Nominatim | Globo 3D offline (~50 KB) y geocodificación / clima sin claves de pago |
| **Protección 24/7 (opcional)** | `android-guard/` (Kotlin + Jetpack Compose) | Control local por histéresis de batería con enchufe Tapo P100 |

---

## 📁 Estructura del repositorio

```text
.
├── src/
│   ├── app/
│   │   ├── marco/          # PWA del marco digital (visor, regalos, globo 3D, galería, modo noche)
│   │   ├── enviar/         # PWA móvil emisor (subida, notas, onboarding, ajustes, respaldo ZIP)
│   │   ├── unirse/         # Flujo de invitación a Hogares compartidos
│   │   └── api/            # Endpoints REST: auth, frame, sender, invites y media proxy privado
│   ├── db/                 # Esquema Drizzle, migraciones SQL y repositorio (Postgres + in-memory)
│   └── lib/                # Autenticación HMAC, cifrado AES-256-GCM/scrypt, R2, rate-limit, Web Push
├── landing/                # Landing estática pública (cerquica.vercel.app — 0 funciones, 0 BD)
├── android-guard/          # App Android opcional (Cerquica Guard) para enchufe Tapo P100 local
├── public/                 # Service Worker (sw.js), iconos PWA e identidad visual SVG
├── DESIGN.md               # Sistema de diseño e identidad visual («Postal Cálida & Marco Vivo»)
├── SECURITY.md             # Modelo de seguridad y reporte de vulnerabilidades
└── CONTRIBUTING.md         # Guía de desarrollo local y contribuciones
```

---

## 🚀 Despliegue paso a paso (tu propia instancia privada)

### 1. Base de datos (Neon Postgres)
1. Crea un proyecto gratuito en [Neon](https://neon.tech) y copia la cadena de conexión *pooled* (`DATABASE_URL`).
2. Aplica el esquema inicial:
   ```bash
   npm install
   npx drizzle-kit push
   ```
   *(O ejecuta en orden las migraciones SQL de `src/db/migrations/` desde el SQL Editor de Neon).*

### 2. Almacenamiento multimedia privado (Cloudflare R2)
1. Crea un bucket en **Cloudflare R2** (p. ej. `cerquica`) y **mantén desactivado el acceso público (`r2.dev`)**.
2. Crea un API Token de R2 con permisos de lectura y escritura únicamente sobre ese bucket (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`).
3. Configura **CORS** en el bucket sustituyendo tu dominio de Vercel:
   ```json
   [
     {
       "AllowedOrigins": ["https://tu-instancia-privada.vercel.app", "http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

### 3. Variables de entorno y despliegue en Vercel
Copia `.env.example` a `.env.local` (o añádelas en las *Environment Variables* de tu proyecto en **Vercel**):
- Genera `SESSION_SECRET` y `ENCRYPTION_KEY` (dos claves distintas de 64 caracteres hex):
  ```bash
  openssl rand -hex 32
  ```
- Define `SENDER_PASSWORD` (clave de arranque para crear tu cuenta fundadora en `/enviar/login`) y `FRAME_PAIR_SECRET` (código para vincular el marco principal).
- *(Opcional, para recibir avisos ❤️ en el móvil)* genera claves VAPID:
  ```bash
  npx web-push generate-vapid-keys
  ```

### 4. Endurecimiento recomendado en producción (Vercel Firewall gratis)
Para proteger tu instancia privada (0 € en plan Hobby):
1. **Usa un subdominio `.vercel.app` privado/aleatorio** para tu familia y no lo publiques en redes ni en tu repositorio.
2. **Mantén desactivado `r2.dev`** en Cloudflare R2 y **nunca subas `.env.local`** a Git.
3. Añade estas **3 reglas gratuitas en Vercel → Firewall → Custom Rules**:
   - **Rate limit en `/api/auth`:** limitar intentos por IP (p. ej. `10 req / 300 s` → `429`).
   - **Geo-challenge:** aplicar *Challenge* a tráfico fuera de tu continente o países habituales.
   - **Exigir cookie en APIs privadas:** bloquear con `403` en el Edge las peticiones a `/api/frame/*` (excepto `/api/frame/state`) y `/api/media/*` que no incluyan la cookie `cerquica_`.

### 5. Primer arranque
1. Abre `https://tu-instancia-privada.vercel.app/enviar/login` y crea tu cuenta de administrador usando `SENDER_PASSWORD`.
2. Completa el cuestionario de 4 pasos (tu nombre, familiares, ciudades, fecha de vuelta y carta de estreno).
3. Copia el enlace mágico de emparejamiento y ábrelo en la tablet del marco.

---

## 📱 Montaje físico recomendado

- **Opción con protección nativa de batería:** tablets como **Lenovo Tab M10 (3ª Gen) / M11** o **Samsung Galaxy Tab A9** (límite de carga nativo 40–80 %) + marco de fotos **21×30 cm** con ~3 cm de fondo sin cristal + cable USB-C acodado de 90°.
- **Opción low-cost (~50 €):** cualquier tablet o móvil Android reciclado + enchufe inteligente **TP-Link Tapo P100** + nuestra app opcional [`Cerquica Guard`](./android-guard/README.md) para mantener la batería entre 30 % y 60 % en local.
- **Modo Kiosko (Fully Kiosk Browser):** apunta *Start URL* a `https://tu-instancia-privada.vercel.app/marco?pair=TU_CODIGO` la primera vez (luego déjala en `/marco`), activa *Fullscreen*, *Keep Screen On*, *Launch on Boot* y horario nocturno (`23:00–08:00`).

---

## 🧪 Desarrollo local y modo demo

Puedes probar Cerquica en local **sin crear cuenta en Neon ni en Cloudflare R2** activando el modo demo en memoria:

```bash
npm install
# En PowerShell:
$env:CERQUICA_LOCAL_DEMO="1"; $env:SESSION_SECRET="dev-secret-change-me-at-least-32-chars-long"; npm run dev
```

Comandos de verificación:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

---

## 🔒 Seguridad y Contribuciones

- Consulta [`SECURITY.md`](./SECURITY.md) para conocer el modelo de seguridad y cómo reportar vulnerabilidades de forma responsable.
- Consulta [`CONTRIBUTING.md`](./CONTRIBUTING.md) y [`DESIGN.md`](./DESIGN.md) si quieres contribuir mejoras o traducciones.

## 📄 Licencia

Distribuido bajo licencia **[MIT](./LICENSE)** — úsalo, adáptalo y regálaselo a quien quieras.

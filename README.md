# 🖼️ Cerquica

**Marco digital conectado Open Source (PWA)** para enviar fotos, vídeos con sonido y notas de texto a distancia y sentir a tu familia (o pareja) un poco más *cerquica*.

> *Open-source self-hostable PWA digital photo frame built with Next.js, Neon Postgres, and Cloudflare R2 (~0 €/month). Place an inexpensive Android tablet inside a regular photo frame and send photos, videos with audio, postcards, and an interactive 3D travel globe from anywhere in the world.*

---

## ✨ Qué incluye

- **Modo Cuadro 100 % limpio (`/marco`):** en reposo parece una foto tradicional pasando recuerdos suavemente, con fondo difuminado para fotos verticales y pies de foto en texto directo sobre la esquina inferior derecha.
- **Cola acumulativa de regalos:** cada foto, vídeo o nota nueva bloquea el marco en una pantalla de regalo (*"[Tu nombre] os ha mandado algo"*) hasta que abran y vean todas las novedades en orden.
- **Carta de estreno navideña:** sobre interactivo en la primera apertura, que queda guardado en el menú para releerlo cuando quieran.
- **Cuenta atrás periódica:** intercala sola cada 5 recuerdos una postal con los días que faltan para volver a casa.
- **Menú oculto por gesto (`swipe up`):** deslizando hacia arriba aparece la **Galería** por meses/filtros, el **Globo terráqueo interactivo 3D** (100 % offline, con arcos desde casa y puntos clicables por ciudad), la **Carta**, el **tiempo actual** en tu ciudad y el botón **❤️ Te echo de menos** (con botones grandes por cada familiar para saber quién te manda el abrazo vía Web Push).
- **PWA Emisor (`/enviar`) con cuestionario inicial en 4 pasos:** al desplegar tu instancia, configuras tu nombre, familia, ciudades, fecha de vuelta y carta directamente desde la app sin tocar código.
- **Coste ~0 €/mes y modo offline:** fotos/miniaturas cacheadas en el Service Worker, metadatos en IndexedDB y sincronización mediante un único `sync/version.json` en Cloudflare R2 (Neon duerme >98 % del día).

---

## 🛠️ Stack

- **Next.js 15 (App Router, TypeScript, Tailwind CSS v4)** — desplegado en Vercel.
- **Neon Postgres + Drizzle ORM** — metadatos, ajustes y reacciones.
- **Cloudflare R2** — almacenamiento de fotos/vídeos (10 GB gratis + 0 € de egress).
- **Open-Meteo** — tiempo y geocodificación de ciudades (gratis, sin API key).
- **`d3-geo` + `world-atlas`** — globo 3D en `<canvas>` 2D, ~50 KB y 100 % offline.

---

## 🚀 Despliegue paso a paso (tu propia instancia)

### 1. Base de datos (Neon Postgres)
1. Crea un proyecto gratuito en [Neon](https://neon.tech) y copia la cadena de conexión *pooled* (`DATABASE_URL`).
2. Aplica el esquema inicial:
   ```bash
   npm install
   npx drizzle-kit push
   ```
   *(También puedes ejecutar directamente `src/db/migrations/0000_init.sql` en el SQL Editor de Neon).*

### 2. Almacenamiento multimedia privado (Cloudflare R2)
1. Crea un bucket en **Cloudflare R2** (ej. `cerquica`) y **mantén desactivado el acceso público (`r2.dev`)**: todas las fotos y vídeos se sirven de forma privada mediante URLs firmadas temporales tras validar la sesión.
2. Crea un API Token de R2 con permisos de lectura y escritura únicamente sobre ese bucket (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`).
3. Configura **CORS** en los ajustes del bucket R2 sustituyendo tu dominio de Vercel:
   ```json
   [
     {
       "AllowedOrigins": ["https://tu-cerquica.vercel.app", "http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

### 3. Variables de entorno y Vercel
Copia `.env.example` a `.env.local` (o añádelas en tu proyecto de **Vercel**):
- Genera `SESSION_SECRET` y `ENCRYPTION_KEY` (claves distintas): `openssl rand -hex 32`
- Elige `SENDER_PASSWORD` (tu clave para `/enviar`) y `FRAME_PAIR_SECRET` (código para vincular la tablet).
- *(Opcional, para recibir avisos de ❤️ en el móvil)* genera claves VAPID:
  ```bash
  npx web-push generate-vapid-keys
  ```

### 4. Endurecimiento recomendado en producción (Vercel Firewall gratis)
Para proteger tu instancia privada (0 € en plan Hobby) y evitar que bots o desconocidos consuman tu cuota:
1. **Usa un subdominio `.vercel.app` privado/aleatorio** para tu familia (no publiques esa URL en tu repo ni en redes).
2. **Mantén desactivado `r2.dev`** en Cloudflare R2 y **nunca subas `.env.local`** a Git.
3. Añade estas **3 reglas gratuitas en Vercel → Firewall → Custom Rules**:
   - **Rate limit en `/api/auth`:** limitar intentos por IP (p. ej. 5 req / 5 min → `429`).
   - **Geo-blocking:** denegar o aplicar *Challenge* a tráfico que no venga de los países donde estáis tú y tu familia (p. ej. `ES` y tu país Erasmus).
   - **Exigir cookie en `/api/frame` y `/api/media`:** bloquear en el Edge peticiones sin cookie `cerquica_` para frenar escáneres antes de ejecutar funciones.

### 5. Primer arranque (cuestionario en 4 pasos)
1. Abre `https://tu-cerquica.vercel.app/enviar` e inicia sesión con `SENDER_PASSWORD`.
2. Completa el cuestionario de 4 pasos (tu nombre, nombres de tu familia, tu ciudad actual, ciudad de casa, fecha de vuelta y carta de estreno).
3. En el paso 4 obtendrás el **enlace de emparejamiento** para la tablet.

---

## 📱 Montaje físico recomendado (Tablet Android en marco)

- **Tablet recomendada:** **Lenovo Tab M10 3ª Gen (10,1" IPS Full HD, USB-C)** o **Lenovo Tab M10 Plus 3ª Gen** (traen **Modo Protección de Batería** nativo que mantiene la carga entre el 40 % y 60 % para estar enchufadas 24/7).
- **Marco:** marco de fotos **21×30 cm** con ~3 cm de fondo (ej. IKEA RÖDALM), sin cristal para no bloquear el táctil + paspartú de cartulina + **cable USB-C acodado de 90°**.
- **Modo Kiosko (Fully Kiosk Browser):**
  1. Activa **Ajustes → Batería → Modo de protección de batería** y desactiva notificaciones del sistema.
  2. Instala **Fully Kiosk Browser** y pon como *Start URL* tu enlace `https://tu-cerquica.vercel.app/marco?pair=TU_CODIGO` (tras el primer arranque, cámbiala a `/marco`).
  3. Activa *Fullscreen*, *Keep Screen On*, *Launch on Boot*, *Sleep Schedule* (`23:00`–`08:00`) y un PIN de salida.

---

## 🧪 Desarrollo local y pruebas

```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build
```

## 📄 Licencia

[MIT](./LICENSE) — úsalo, adáptalo y regálaselo a quien quieras.

# Contribuir a Cerquica

¡Gracias por tu interés en mejorar **Cerquica**! Las contribuciones, reportes de fallos, mejoras de accesibilidad y traducciones son muy bienvenidas.

## Requisitos previos

- **Node.js** `>= 20` y `npm`
- *(Opcional, solo para `android-guard/`)* Android Studio / JDK 17 + Android SDK 34

## Entorno local rápido (sin Neon ni Cloudflare R2)

Puedes arrancar el proyecto completo en modo demo en memoria:

```bash
npm install
# macOS / Linux:
CERQUICA_LOCAL_DEMO=1 SESSION_SECRET="dev-secret-change-me-at-least-32-chars-long" npm run dev

# Windows PowerShell:
$env:CERQUICA_LOCAL_DEMO="1"; $env:SESSION_SECRET="dev-secret-change-me-at-least-32-chars-long"; npm run dev
```

- Modo marco: `http://localhost:3000/marco?pair=demo`
- Modo emisor: `http://localhost:3000/enviar`

## Antes de abrir un Pull Request

1. Lee [`DESIGN.md`](./DESIGN.md) si modificas interfaz, colores, tipografía o textos en `/marco` o `/enviar`.
2. Mantén el repositorio libre de datos personales, URLs privadas, credenciales o archivos `.env*`.
3. Ejecuta las comprobaciones completas y asegúrate de que pasan sin errores:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

4. Describe claramente el problema resuelto o la mejora aportada en tu PR.

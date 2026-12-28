# Política de Seguridad — Cerquica

## Modelo de seguridad

Cerquica está diseñado para desplegarse como una **instancia privada self-hosted** por familia o grupo cercano:

- **Almacenamiento 100 % privado:** los buckets de Cloudflare R2 se mantienen sin acceso público (`r2.dev` desactivado). Toda foto, miniatura y vídeo se sirve tras validar la sesión mediante `/api/media/[...key]` con verificación de pertenencia al marco/hogar, lista blanca de tipos MIME y cabecera `Content-Security-Policy: default-src 'none'; sandbox`.
- **Autenticación y sesiones:**
  - Contraseñas hasheadas con `crypto.scrypt` y sal aleatoria de 16 bytes por usuario (`src/lib/crypto.ts`).
  - Cookies de sesión `HttpOnly`, `Secure` (en producción) y `SameSite=Lax`, firmadas con HMAC-SHA256 (`src/lib/auth.ts`).
  - Sin registro público abierto: tras crear la cuenta fundadora mediante `SENDER_PASSWORD`, solo se pueden unir usuarios con un enlace de invitación privado (`/unirse?code=...`) con códigos de 64 bits de entropía.
- **Cifrado de credenciales BYO-R2:** las credenciales de buckets propios de Cloudflare R2 se cifran en reposo con **AES-256-GCM** usando una `ENCRYPTION_KEY` independiente de `SESSION_SECRET` y nunca se devuelven en respuestas JSON.
- **Validación estricta y protección anti-SSRF / anti-XSS:**
  - Validación de esquemas con Zod en todas las rutas de API y consultas parametrizadas con Drizzle ORM.
  - Verificación de firmas binarias (*magic bytes*) en las subidas a través del proxy del servidor (`/api/sender/upload-proxy` y `/api/sender/upload-complete`).
  - Validación estricta de `accountId` / `bucketName` en BYO-R2 y de endpoints HTTPS públicos en Web Push para impedir ataques SSRF.
  - Limitación de velocidad (*rate limiting*) en autenticación, emparejamiento, invitaciones, pruebas de R2 y pruebas de notificaciones.
  - Cabeceras de seguridad HTTP (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`) y `poweredByHeader: false`.

## Reportar una vulnerabilidad

Si detectas una vulnerabilidad de seguridad en Cerquica o en `android-guard`, por favor **no abras un issue público** con detalles explotables.

1. Usa la pestaña **Security → Advisories → Report a vulnerability** en GitHub para abrir un aviso privado.
2. Incluye pasos reproducibles, impacto estimado y, si es posible, una propuesta de mitigación.

Responderemos lo antes posible para confirmar el problema y coordinar la corrección antes de hacerlo público.

# Cerquica Guard (Android APK)

Aplicación Android nativa y minimalista en **Kotlin + Jetpack Compose** para **reutilizar cualquier móvil o tablet Android antiguo (Android 8.0+ / API 26+)** como marco digital 24/7 sin que se degrade ni se hinche la batería, **sin root** y sin depender de protección nativa del fabricante.

---

## 💡 Cómo funciona

En lugar de dejar el dispositivo enchufado al 100 % todo el año, **Cerquica Guard** lee en segundo plano el porcentaje y estado físico real de la batería (`EXTRA_PLUGGED`) y controla en **red local (LAN)** un enchufe inteligente **TP-Link Tapo P100** (~10 €) mediante el protocolo **KLAP v2** (con fallback automático a **KLAP v1** y re-handshake automático ante `HTTP 403`):

| Estado de batería | Carga física (`EXTRA_PLUGGED`) | Acción sobre el Tapo P100 |
| :--- | :--- | :--- |
| `<= 30 %` *(configurable)* | Descargando | Enciende el enchufe (`device_on = true`) |
| `>= 60 %` *(configurable)* | Cargando | Apaga el enchufe (`device_on = false`) |
| Entre `30 %` y `60 %` | Cualquiera | Zona de histéresis (no conmuta el relé) |

### Resiliencia 24/7 y seguridad
- **`ForegroundService` (`specialUse`) + `BootReceiver` + Watchdog `WorkManager` (cada 15 min):** se reinicia sola tras encender la tablet y vigila que Android no cierre el servicio.
- **Verificación física real + backoff exponencial:** 20 segundos después de ordenar `ON`/`OFF` comprueba si el dispositivo está realmente cargando o descargando; si falla el Wi-Fi reintenta automáticamente (`30 s → 60 s → 120 s → 180 s`).
- **100 % local y cifrado:** la contraseña de Tapo se guarda con `EncryptedSharedPreferences` (`AES256-GCM` respaldado por Android Keystore), `android:allowBackup="false"`, y todo el tráfico va directo por tu Wi-Fi local (sin nube intermedia).

---

## 🛠️ Guía paso a paso para reutilizar un dispositivo antiguo

### 1. Configurar el enchufe Tapo P100 y el router (5 minutos)
1. En la app oficial de **Tapo**:
   - Activa el control local: **`Yo → Servicios de terceros → Compatibilidad con terceros → Activar`** *(obligatorio; si está desactivado, el enchufe rechaza el handshake con `HTTP 403`)*.
   - En los ajustes del enchufe: **`Estado de encendido → Encendido (ON)`** *(para recuperar carga automáticamente tras un corte de luz)*.
   - Crea un **horario de rescate diario**: **Encender todos los días a las 07:30** *(red de seguridad: si algún día cae el Wi-Fi estando en OFF, el dispositivo nunca se quedará al 0 % apagado para siempre; si Cerquica Guard sigue viva y la batería supera el máximo, volverá a apagarlo al minuto)*.
   - **No actualices el firmware del enchufe** una vez comprobado que responde bien a la app.
2. En el **router de casa**:
   - Asigna una **IP local fija por DHCP** (reserva por dirección MAC) al Tapo P100 (p. ej. `192.168.1.50`) para que no cambie al reiniciar el router.

### 2. Compilar e instalar la APK

#### Opción A — Desde terminal (JDK 17 + Android SDK 34)
```bash
cd android-guard

# 1. Ejecutar los 14 tests unitarios (KLAP v2/v1, MockWebServer e histéresis)
./gradlew testDebugUnitTest

# 2. Compilar la APK
./gradlew assembleDebug
```
*(En Windows PowerShell usa `.\gradlew.bat testDebugUnitTest` y `.\gradlew.bat assembleDebug`.)*

La APK generada quedará en:
```text
android-guard/app/build/outputs/apk/debug/app-debug.apk
```

Para instalarla por USB con ADB (o cópiala por cable/WhatsApp/Drive y ábrela en el dispositivo):
```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

#### Opción B — Desde Android Studio
1. Abre directamente la carpeta `android-guard/` en **Android Studio**.
2. Espera a que Gradle sincronice automáticamente (generará `local.properties` de forma local; está ignorado en `.gitignore`).
3. Pulsa **Build → Build Bundle(s) / APK(s) → Build APK(s)** o ejecuta directamente en el dispositivo conectado por USB.

*(También puedes descargar el artefacto `cerquica-guard-debug-apk` generado automáticamente en la pestaña **Actions → CI** de GitHub).*

### 3. Configurar Cerquica Guard y permisos anti-cierre en Android
1. Abre **Cerquica Guard** en el móvil/tablet del marco e introduce:
   - **IP local del enchufe** (ej. `192.168.1.50`), **email** y **contraseña** de tu cuenta Tapo.
   - Rango objetivo recomendado: **`30 % – 60 %`**.
2. Pulsa **Guardar configuración** → **Probar conexión** y verifica los botones manuales **Encender** y **Apagar**.
3. Pulsa **Desactivar optimización de batería** y **Permitir notificaciones** (Android 13+).
4. **En capas Android agresivas** (Realme UI / ColorOS / MIUI / HyperOS / Samsung One UI), aplica estos ajustes a **Cerquica Guard** y a **Fully Kiosk Browser**:
   - *Batería:* **Sin restricciones** / desactivar optimización en segundo plano y congelación rápida.
   - *Inicio automático:* **Permitir inicio automático** y **actividad en segundo plano**.
   - *Recientes:* poner el **candado** a ambas apps en el selector de apps recientes.
5. Activa el interruptor principal **«Activar protección de batería»** y deja **Fully Kiosk Browser** apuntando a tu instancia privada de Cerquica (`/marco`).

---

## 📁 Estructura del módulo

```text
android-guard/
├── app/src/main/java/com/cerquica/guard/
│   ├── MainActivity.kt               # Pantalla única Material 3 (estado, config, pruebas y log)
│   ├── config/GuardPreferences.kt    # Preferencias + EncryptedSharedPreferences + log rotado
│   ├── logic/BatteryPolicy.kt        # Histéresis configurable y cooldown (lógica pura testeada)
│   ├── tapo/
│   │   ├── KlapCipher.kt             # Cifrado KLAP v2/v1 en Kotlin puro (AES-128-CBC + SHA-256)
│   │   └── TapoKlapClient.kt         # Handshake1/2, sesión TP_SESSIONID y re-handshake en 403
│   └── service/
│       ├── BatteryGuardService.kt    # ForegroundService + verificación física + backoff
│       ├── BootReceiver.kt           # Arranque tras reinicio o actualización
│       └── GuardWatchdogWorker.kt    # WorkManager cada 15 min
└── app/src/test/java/com/cerquica/guard/
    ├── logic/BatteryPolicyTest.kt
    └── tapo/{KlapCipherTest.kt,TapoKlapClientTest.kt}
```

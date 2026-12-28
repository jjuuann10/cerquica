package com.cerquica.guard.tapo

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.TimeUnit

data class TapoDeviceInfo(
    val deviceOn: Boolean,
    val model: String,
    val firmwareVersion: String,
    val hardwareVersion: String,
    val rssi: Int?,
    val nickname: String?,
    val protocolVersion: KlapProtocolVersion
)

open class TapoException(message: String, cause: Throwable? = null) : IOException(message, cause)

class TapoThirdPartyDisabledException(
    message: String = "HTTP 403: activa Compatibilidad con terceros en la app de Tapo (Yo → Servicios de terceros → Compatibilidad con terceros)."
) : TapoException(message)

class TapoAuthException(message: String) : TapoException(message)

class TapoSessionExpiredException(message: String) : TapoException(message)

/**
 * Local LAN client for TP-Link Tapo P100 smart plugs using KLAP v2 (with automatic KLAP v1 fallback).
 */
class TapoKlapClient(
    private val host: String,
    private val email: String,
    private val password: String,
    private val port: Int = 80,
    private val httpClient: OkHttpClient = defaultHttpClient(),
    private val seedGenerator: () -> ByteArray = { defaultSeed() }
) {
    private val mutex = Mutex()
    private var session: KlapSession? = null

    private data class KlapSession(
        val sessionId: String,
        val cipher: KlapCipher
    )

    private val baseUrl: String
        get() {
            val cleaned = host.trim().removePrefix("http://").removePrefix("https://").trimEnd('/')
            return if (cleaned.contains(":")) {
                "http://$cleaned"
            } else if (port == 80) {
                "http://$cleaned"
            } else {
                "http://$cleaned:$port"
            }
        }

    suspend fun getDeviceInfo(): TapoDeviceInfo = withContext(Dispatchers.IO) {
        val payload = JSONObject().put("method", "get_device_info").toString()
        val (json, version) = executeAuthorizedRequest(payload)
        val result = json.optJSONObject("result")
            ?: throw TapoException("Respuesta get_device_info sin campo 'result'")

        val rawNickname = result.optString("nickname", "")
        val decodedNickname = decodeBase64OrNull(rawNickname)

        TapoDeviceInfo(
            deviceOn = result.optBoolean("device_on", false),
            model = result.optString("model", "Tapo P100"),
            firmwareVersion = result.optString("fw_ver", "desconocido"),
            hardwareVersion = result.optString("hw_ver", "desconocido"),
            rssi = if (result.has("rssi")) result.optInt("rssi") else null,
            nickname = decodedNickname,
            protocolVersion = version
        )
    }

    suspend fun setDeviceOn(on: Boolean): Unit = withContext(Dispatchers.IO) {
        val payload = JSONObject()
            .put("method", "set_device_info")
            .put("params", JSONObject().put("device_on", on))
            .toString()
        executeAuthorizedRequest(payload)
    }

    suspend fun invalidateSession() {
        mutex.withLock {
            session = null
        }
    }

    private suspend fun executeAuthorizedRequest(jsonPayload: String): Pair<JSONObject, KlapProtocolVersion> {
        return mutex.withLock {
            var activeSession = session ?: performHandshakeLocked().also { session = it }
            try {
                val responseJson = sendEncryptedRequestLocked(activeSession, jsonPayload)
                responseJson to activeSession.cipher.version
            } catch (e: TapoSessionExpiredException) {
                session = null
                activeSession = performHandshakeLocked().also { session = it }
                val responseJson = sendEncryptedRequestLocked(activeSession, jsonPayload)
                responseJson to activeSession.cipher.version
            } catch (e: KlapCryptoException) {
                session = null
                activeSession = performHandshakeLocked().also { session = it }
                val responseJson = sendEncryptedRequestLocked(activeSession, jsonPayload)
                responseJson to activeSession.cipher.version
            }
        }
    }

    private fun performHandshakeLocked(): KlapSession {
        val localSeed = seedGenerator()
        require(localSeed.size == KlapCipher.SEED_LENGTH) { "localSeed debe tener 16 bytes" }

        val handshake1Request = Request.Builder()
            .url("$baseUrl/app/handshake1")
            .post(localSeed.toRequestBody(OCTET_STREAM))
            .build()

        val (sessionId, remoteSeed, serverHash) = httpClient.newCall(handshake1Request).execute().use { resp ->
            when (resp.code) {
                403 -> throw TapoThirdPartyDisabledException()
                200 -> Unit
                else -> throw TapoException("handshake1 falló con HTTP ${resp.code}")
            }

            val cookie = extractSessionCookie(resp.headers("Set-Cookie"))
                ?: throw TapoException("handshake1 no devolvió cookie TP_SESSIONID")

            val bodyBytes = resp.body?.bytes()
                ?: throw TapoException("handshake1 devolvió cuerpo vacío")

            if (bodyBytes.size != 48) {
                throw TapoException(
                    "handshake1 devolvió ${bodyBytes.size} bytes (se esperaban 48)"
                )
            }

            Triple(
                cookie,
                bodyBytes.copyOfRange(0, 16),
                bodyBytes.copyOfRange(16, 48)
            )
        }

        val authHashV2 = KlapCipher.authHashV2(email, password)
        val expectedV2 = KlapCipher.expectedServerHashV2(localSeed, remoteSeed, authHashV2)

        val (version, activeAuthHash, clientHash) = if (MessageDigest.isEqual(serverHash, expectedV2)) {
            Triple(
                KlapProtocolVersion.V2,
                authHashV2,
                KlapCipher.clientHashV2(remoteSeed, localSeed, authHashV2)
            )
        } else {
            val authHashV1 = KlapCipher.authHashV1(email, password)
            val expectedV1 = KlapCipher.expectedServerHashV1(localSeed, authHashV1)
            if (MessageDigest.isEqual(serverHash, expectedV1)) {
                Triple(
                    KlapProtocolVersion.V1,
                    authHashV1,
                    KlapCipher.clientHashV1(remoteSeed, authHashV1)
                )
            } else {
                throw TapoAuthException(
                    "Credenciales de Tapo incorrectas (email o contraseña rechazados en handshake1)."
                )
            }
        }

        val handshake2Request = Request.Builder()
            .url("$baseUrl/app/handshake2")
            .header("Cookie", "TP_SESSIONID=$sessionId")
            .post(clientHash.toRequestBody(OCTET_STREAM))
            .build()

        httpClient.newCall(handshake2Request).execute().use { resp ->
            when (resp.code) {
                200 -> Unit
                403 -> throw TapoAuthException(
                    "handshake2 rechazado (HTTP 403): verifica email y contraseña de Tapo."
                )
                else -> throw TapoException("handshake2 falló con HTTP ${resp.code}")
            }
        }

        val cipher = KlapCipher.fromSeeds(
            localSeed = localSeed,
            remoteSeed = remoteSeed,
            authHash = activeAuthHash,
            version = version
        )
        return KlapSession(sessionId = sessionId, cipher = cipher)
    }

    private fun sendEncryptedRequestLocked(activeSession: KlapSession, jsonPayload: String): JSONObject {
        val packet = activeSession.cipher.encryptJson(jsonPayload)
        val request = Request.Builder()
            .url("$baseUrl/app/request?seq=${packet.seq}")
            .header("Cookie", "TP_SESSIONID=${activeSession.sessionId}")
            .post(packet.payload.toRequestBody(OCTET_STREAM))
            .build()

        val responseBytes = httpClient.newCall(request).execute().use { resp ->
            when (resp.code) {
                200 -> resp.body?.bytes()
                    ?: throw TapoException("Respuesta vacía en /app/request")
                403 -> throw TapoSessionExpiredException("Sesión Tapo caducada (HTTP 403)")
                else -> throw TapoException("/app/request falló con HTTP ${resp.code}")
            }
        }

        val decryptedText = activeSession.cipher.decryptToJson(
            packetSeq = packet.seq,
            responseBytes = responseBytes,
            requireValidSignature = false
        )

        val json = try {
            JSONObject(decryptedText)
        } catch (e: Exception) {
            throw KlapCryptoException("JSON inválido tras descifrar respuesta Tapo", e)
        }

        val errorCode = json.optInt("error_code", -1)
        if (errorCode != 0) {
            throw TapoException("El enchufe Tapo devolvió error_code=$errorCode")
        }

        return json
    }

    companion object {
        private val OCTET_STREAM = "application/octet-stream".toMediaType()
        private val SESSION_COOKIE_REGEX = Regex("""TP_SESSIONID=([^;\s]+)""")

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .writeTimeout(8, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .build()

        private fun defaultSeed(): ByteArray =
            ByteArray(KlapCipher.SEED_LENGTH).also { SecureRandom().nextBytes(it) }

        internal fun extractSessionCookie(setCookieHeaders: List<String>): String? {
            for (header in setCookieHeaders) {
                val match = SESSION_COOKIE_REGEX.find(header)
                if (match != null) {
                    return match.groupValues[1]
                }
            }
            return null
        }

        private fun decodeBase64OrNull(raw: String): String? {
            if (raw.isBlank()) return null
            return try {
                val bytes = Base64.getDecoder().decode(raw)
                String(bytes, Charsets.UTF_8).takeIf { it.isNotBlank() }
            } catch (_: IllegalArgumentException) {
                raw
            }
        }
    }
}

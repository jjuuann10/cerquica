package com.cerquica.guard.tapo

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class TapoKlapClientTest {

    private lateinit var server: MockWebServer

    private val email = "Familia@Cerquica.app"
    private val password = "TapoPassword!2026"
    private val fixedLocalSeed = ByteArray(16) { (it + 1).toByte() }
    private val fixedRemoteSeed = ByteArray(16) { (0x50 + it).toByte() }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun `full KLAP v2 handshake getDeviceInfo and setDeviceOn succeed`() = runTest {
        val deviceOnState = AtomicBoolean(false)
        val handshakeCount = AtomicInteger(0)

        server.dispatcher = createFakeTapoDispatcher(
            protocolVersion = KlapProtocolVersion.V2,
            deviceOnState = deviceOnState,
            handshakeCount = handshakeCount
        )

        val client = TapoKlapClient(
            host = server.hostName,
            port = server.port,
            email = email,
            password = password,
            seedGenerator = { fixedLocalSeed }
        )

        val info1 = client.getDeviceInfo()
        assertEquals("P100", info1.model)
        assertEquals("1.3.2 Build 240101", info1.firmwareVersion)
        assertEquals(-46, info1.rssi)
        assertEquals("Marco Cerquica", info1.nickname)
        assertFalse(info1.deviceOn)
        assertEquals(KlapProtocolVersion.V2, info1.protocolVersion)
        assertEquals(1, handshakeCount.get())

        client.setDeviceOn(true)
        assertTrue(deviceOnState.get())
        // Reuses session without re-handshaking
        assertEquals(1, handshakeCount.get())

        val info2 = client.getDeviceInfo()
        assertTrue(info2.deviceOn)
        assertEquals(1, handshakeCount.get())
    }

    @Test
    fun `expired session returning 403 on request triggers automatic re-handshake and retries once`() = runTest {
        val deviceOnState = AtomicBoolean(false)
        val handshakeCount = AtomicInteger(0)
        val expireNextRequest = AtomicBoolean(true)

        server.dispatcher = createFakeTapoDispatcher(
            protocolVersion = KlapProtocolVersion.V2,
            deviceOnState = deviceOnState,
            handshakeCount = handshakeCount,
            failRequestWith403Once = expireNextRequest
        )

        val client = TapoKlapClient(
            host = server.hostName,
            port = server.port,
            email = email,
            password = password,
            seedGenerator = { fixedLocalSeed }
        )

        client.setDeviceOn(true)
        assertTrue(deviceOnState.get())
        assertEquals(2, handshakeCount.get())
    }

    @Test
    fun `handshake1 HTTP 403 reports clear message about third-party compatibility`() = runTest {
        server.enqueue(MockResponse().setResponseCode(403))

        val client = TapoKlapClient(
            host = server.hostName,
            port = server.port,
            email = email,
            password = password,
            seedGenerator = { fixedLocalSeed }
        )

        try {
            client.getDeviceInfo()
            fail("Expected TapoThirdPartyDisabledException")
        } catch (e: TapoThirdPartyDisabledException) {
            assertTrue(e.message!!.contains("Compatibilidad con terceros"))
        }
    }

    @Test
    fun `falls back automatically to KLAP v1 when plug replies with v1 handshake1 hash`() = runTest {
        val deviceOnState = AtomicBoolean(true)
        val handshakeCount = AtomicInteger(0)

        server.dispatcher = createFakeTapoDispatcher(
            protocolVersion = KlapProtocolVersion.V1,
            deviceOnState = deviceOnState,
            handshakeCount = handshakeCount
        )

        val client = TapoKlapClient(
            host = server.hostName,
            port = server.port,
            email = email,
            password = password,
            seedGenerator = { fixedLocalSeed }
        )

        val info = client.getDeviceInfo()
        assertEquals(KlapProtocolVersion.V1, info.protocolVersion)
        assertTrue(info.deviceOn)

        client.setDeviceOn(false)
        assertFalse(deviceOnState.get())
    }

    @Test
    fun `wrong password fails handshake1 with TapoAuthException`() = runTest {
        server.dispatcher = createFakeTapoDispatcher(
            protocolVersion = KlapProtocolVersion.V2,
            deviceOnState = AtomicBoolean(false),
            handshakeCount = AtomicInteger(0)
        )

        val client = TapoKlapClient(
            host = server.hostName,
            port = server.port,
            email = email,
            password = "WrongPassword",
            seedGenerator = { fixedLocalSeed }
        )

        try {
            client.getDeviceInfo()
            fail("Expected TapoAuthException")
        } catch (_: TapoAuthException) {
            // Expected
        }
    }

    private fun createFakeTapoDispatcher(
        protocolVersion: KlapProtocolVersion,
        deviceOnState: AtomicBoolean,
        handshakeCount: AtomicInteger,
        failRequestWith403Once: AtomicBoolean = AtomicBoolean(false)
    ): Dispatcher {
        val authHash = when (protocolVersion) {
            KlapProtocolVersion.V2 -> KlapCipher.authHashV2(email, password)
            KlapProtocolVersion.V1 -> KlapCipher.authHashV1(email, password)
        }

        return object : Dispatcher() {
            private var activeCookie: String? = null
            private var serverCipher: KlapCipher? = null
            private var expectedClientHash: ByteArray? = null

            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path ?: return MockResponse().setResponseCode(404)
                return when {
                    path == "/app/handshake1" -> {
                        val localSeed = request.body.readByteArray()
                        val sessionNum = handshakeCount.incrementAndGet()
                        val cookie = "SESSION_$sessionNum"
                        activeCookie = cookie

                        val serverHash = when (protocolVersion) {
                            KlapProtocolVersion.V2 -> KlapCipher.expectedServerHashV2(localSeed, fixedRemoteSeed, authHash)
                            KlapProtocolVersion.V1 -> KlapCipher.expectedServerHashV1(localSeed, authHash)
                        }
                        expectedClientHash = when (protocolVersion) {
                            KlapProtocolVersion.V2 -> KlapCipher.clientHashV2(fixedRemoteSeed, localSeed, authHash)
                            KlapProtocolVersion.V1 -> KlapCipher.clientHashV1(fixedRemoteSeed, authHash)
                        }
                        serverCipher = KlapCipher.fromSeeds(localSeed, fixedRemoteSeed, authHash, protocolVersion)

                        MockResponse()
                            .setResponseCode(200)
                            .addHeader("Set-Cookie", "TP_SESSIONID=$cookie; TIMEOUT=86400")
                            .setBody(Buffer().write(fixedRemoteSeed + serverHash))
                    }

                    path == "/app/handshake2" -> {
                        val cookieHeader = request.getHeader("Cookie")
                        if (cookieHeader != "TP_SESSIONID=$activeCookie") {
                            return MockResponse().setResponseCode(403)
                        }
                        val receivedClientHash = request.body.readByteArray()
                        if (!receivedClientHash.contentEquals(expectedClientHash)) {
                            return MockResponse().setResponseCode(403)
                        }
                        MockResponse().setResponseCode(200)
                    }

                    path.startsWith("/app/request") -> {
                        if (failRequestWith403Once.compareAndSet(true, false)) {
                            return MockResponse().setResponseCode(403)
                        }
                        val cookieHeader = request.getHeader("Cookie")
                        if (cookieHeader != "TP_SESSIONID=$activeCookie") {
                            return MockResponse().setResponseCode(403)
                        }
                        val seqParam = path.substringAfter("seq=").toInt()
                        val cipher = serverCipher ?: return MockResponse().setResponseCode(500)
                        val bodyBytes = request.body.readByteArray()
                        val plainJson = cipher.decryptToJson(seqParam, bodyBytes, requireValidSignature = true)
                        val reqObj = JSONObject(plainJson)
                        val method = reqObj.getString("method")

                        val respObj = when (method) {
                            "set_device_info" -> {
                                val on = reqObj.getJSONObject("params").getBoolean("device_on")
                                deviceOnState.set(on)
                                JSONObject().put("error_code", 0)
                            }
                            "get_device_info" -> {
                                val encodedNick = Base64.getEncoder()
                                    .encodeToString("Marco Cerquica".toByteArray(Charsets.UTF_8))
                                JSONObject()
                                    .put("error_code", 0)
                                    .put(
                                        "result",
                                        JSONObject()
                                            .put("device_on", deviceOnState.get())
                                            .put("model", "P100")
                                            .put("fw_ver", "1.3.2 Build 240101")
                                            .put("hw_ver", "1.0")
                                            .put("rssi", -46)
                                            .put("nickname", encodedNick)
                                    )
                            }
                            else -> JSONObject().put("error_code", -1002)
                        }

                        // Encrypt response with the exact same seqParam
                        val responsePacket = cipher.encryptJson(respObj.toString())
                        assertEquals(seqParam, responsePacket.seq)
                        MockResponse()
                            .setResponseCode(200)
                            .setBody(Buffer().write(responsePacket.payload))
                    }

                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
    }
}

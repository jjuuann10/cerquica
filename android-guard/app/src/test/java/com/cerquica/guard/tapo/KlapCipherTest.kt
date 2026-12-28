package com.cerquica.guard.tapo

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest

class KlapCipherTest {

    @Test
    fun `authHashV2 matches SHA256 of SHA1 email concatenated with SHA1 password and normalizes email`() {
        val emailRaw = "  User@Example.COM  "
        val password = "MySecretPassword123!"

        val expectedUserSha1 = MessageDigest.getInstance("SHA-1")
            .digest("user@example.com".toByteArray(Charsets.UTF_8))
        val expectedPassSha1 = MessageDigest.getInstance("SHA-1")
            .digest(password.toByteArray(Charsets.UTF_8))
        val expectedAuthHash = MessageDigest.getInstance("SHA-256").apply {
            update(expectedUserSha1)
            update(expectedPassSha1)
        }.digest()

        val actual = KlapCipher.authHashV2(emailRaw, password)
        assertEquals(32, actual.size)
        assertArrayEquals(expectedAuthHash, actual)
    }

    @Test
    fun `fromSeeds derives deterministic lsk ivPrefix signed seq and ldk`() {
        val localSeed = ByteArray(16) { (it + 1).toByte() }
        val remoteSeed = ByteArray(16) { (it + 17).toByte() }
        val authHash = KlapCipher.authHashV2("marco@cerquica.app", "clave-prueba")
        val seedMaterial = localSeed + remoteSeed + authHash

        val expectedLsk = KlapCipher.sha256("lsk".toByteArray(), seedMaterial).copyOfRange(0, 16)
        val expectedIvHash = KlapCipher.sha256("iv".toByteArray(), seedMaterial)
        val expectedIvPrefix = expectedIvHash.copyOfRange(0, 12)
        val expectedSeq = ByteBuffer.wrap(expectedIvHash, 12, 4).order(ByteOrder.BIG_ENDIAN).int
        val expectedLdk = KlapCipher.sha256("ldk".toByteArray(), seedMaterial).copyOfRange(0, 28)

        val cipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHash, KlapProtocolVersion.V2)

        assertEquals(16, cipher.key.size)
        assertEquals(12, cipher.ivPrefix.size)
        assertEquals(28, cipher.sig.size)
        assertArrayEquals(expectedLsk, cipher.key)
        assertArrayEquals(expectedIvPrefix, cipher.ivPrefix)
        assertEquals(expectedSeq, cipher.seq)
        assertArrayEquals(expectedLdk, cipher.sig)
    }

    @Test
    fun `initial seq supports negative signed 32-bit big-endian values when MSB is 1`() {
        val authHash = KlapCipher.authHashV2("test@example.com", "pass")
        var foundNegative = false
        var foundPositive = false

        for (i in 0 until 64) {
            val localSeed = ByteArray(16) { (i + it).toByte() }
            val remoteSeed = ByteArray(16) { (i * 3 + it).toByte() }
            val seedMaterial = localSeed + remoteSeed + authHash
            val ivHash = KlapCipher.sha256("iv".toByteArray(), seedMaterial)
            val msbSet = (ivHash[12].toInt() and 0x80) != 0

            val cipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHash)
            if (msbSet) {
                assertTrue("Expected negative seq when MSB is 1, got ${cipher.seq}", cipher.seq < 0)
                foundNegative = true
            } else {
                assertTrue("Expected non-negative seq when MSB is 0, got ${cipher.seq}", cipher.seq >= 0)
                foundPositive = true
            }
            if (foundNegative && foundPositive) break
        }

        assertTrue("Should have tested at least one negative seq", foundNegative)
        assertTrue("Should have tested at least one positive seq", foundPositive)
    }

    @Test
    fun `encrypt and decrypt round-trip increments seq and verifies 32-byte signature`() {
        val localSeed = ByteArray(16) { (0xA0 + it).toByte() }
        val remoteSeed = ByteArray(16) { (0x10 + it).toByte() }
        val authHash = KlapCipher.authHashV2("juan@cerquica.app", "erasmus2026")

        val clientCipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHash, KlapProtocolVersion.V2)
        val serverCipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHash, KlapProtocolVersion.V2)

        val initialSeq = clientCipher.seq
        val json1 = """{"method":"set_device_info","params":{"device_on":true}}"""
        val packet1 = clientCipher.encryptJson(json1)

        assertEquals(initialSeq + 1, packet1.seq)
        assertTrue(packet1.payload.size > KlapCipher.SIGNATURE_LENGTH)
        assertTrue(serverCipher.verifyPacketSignature(packet1.seq, packet1.payload))
        assertEquals(json1, serverCipher.decryptToJson(packet1.seq, packet1.payload, requireValidSignature = true))

        // Tampering with a single byte must fail signature check
        val tampered = packet1.payload.copyOf()
        tampered[tampered.lastIndex] = (tampered.last().toInt() xor 0xFF).toByte()
        assertFalse(serverCipher.verifyPacketSignature(packet1.seq, tampered))
        try {
            serverCipher.decryptToJson(packet1.seq, tampered, requireValidSignature = true)
            fail("Expected KlapCryptoException for tampered signature")
        } catch (_: KlapCryptoException) {
            // Expected
        }

        // Second packet increments seq again
        val json2 = """{"method":"get_device_info"}"""
        val packet2 = clientCipher.encryptJson(json2)
        assertEquals(initialSeq + 2, packet2.seq)
        assertEquals(json2, serverCipher.decryptToJson(packet2.seq, packet2.payload, requireValidSignature = true))
    }

    @Test
    fun `KLAP v1 round-trip encrypts and decrypts without 32-byte signature prefix`() {
        val localSeed = ByteArray(16) { (it * 2).toByte() }
        val remoteSeed = ByteArray(16) { (it * 5).toByte() }
        val authHashV1 = KlapCipher.authHashV1("legacy@tapo.local", "oldpass")

        val clientCipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHashV1, KlapProtocolVersion.V1)
        val serverCipher = KlapCipher.fromSeeds(localSeed, remoteSeed, authHashV1, KlapProtocolVersion.V1)

        val payload = """{"method":"set_device_info","params":{"device_on":false}}"""
        val packet = clientCipher.encryptJson(payload)
        assertEquals(payload, serverCipher.decryptToJson(packet.seq, packet.payload))
    }
}

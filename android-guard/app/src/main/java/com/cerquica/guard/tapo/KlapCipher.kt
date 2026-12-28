package com.cerquica.guard.tapo

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

enum class KlapProtocolVersion {
    V2,
    V1
}

class KlapCryptoException(message: String, cause: Throwable? = null) : Exception(message, cause)

data class EncryptedPacket(
    val seq: Int,
    val payload: ByteArray
)

/**
 * Pure Kotlin/JVM implementation of TP-Link Tapo KLAP v2 (with KLAP v1 fallback) cipher.
 *
 * Key derivation (with seedMaterial = localSeed || remoteSeed || authHash):
 * - key      = SHA256("lsk" || seedMaterial)[0..15]  (16 bytes, AES-128)
 * - ivHash   = SHA256("iv"  || seedMaterial)         (32 bytes)
 * - ivPrefix = ivHash[0..11]                         (12 bytes)
 * - seq      = int32_big_endian_signed(ivHash[12..15])
 * - sig      = SHA256("ldk" || seedMaterial)[0..27]  (28 bytes)
 */
class KlapCipher private constructor(
    val key: ByteArray,
    val ivPrefix: ByteArray,
    initialSeq: Int,
    val sig: ByteArray,
    val version: KlapProtocolVersion
) {
    private var currentSeq: Int = initialSeq

    val seq: Int
        get() = currentSeq

    fun encrypt(plaintext: ByteArray): EncryptedPacket {
        currentSeq += 1
        val packetSeq = currentSeq
        val seqBytes = intToBigEndian(packetSeq)
        val iv = ivPrefix + seqBytes
        val ciphertext = aesCbcEncrypt(key, iv, plaintext)
        val payload = when (version) {
            KlapProtocolVersion.V2 -> {
                val signature = computeSignature(packetSeq, ciphertext)
                signature + ciphertext
            }
            KlapProtocolVersion.V1 -> ciphertext
        }
        return EncryptedPacket(seq = packetSeq, payload = payload)
    }

    fun encryptJson(json: String): EncryptedPacket =
        encrypt(json.toByteArray(Charsets.UTF_8))

    fun computeSignature(packetSeq: Int, ciphertext: ByteArray): ByteArray {
        val seqBytes = intToBigEndian(packetSeq)
        return sha256(sig, seqBytes, ciphertext)
    }

    fun verifyPacketSignature(packetSeq: Int, packet: ByteArray): Boolean {
        if (version == KlapProtocolVersion.V1) return packet.isNotEmpty()
        if (packet.size <= SIGNATURE_LENGTH) return false
        val receivedSig = packet.copyOfRange(0, SIGNATURE_LENGTH)
        val ciphertext = packet.copyOfRange(SIGNATURE_LENGTH, packet.size)
        val expectedSig = computeSignature(packetSeq, ciphertext)
        return MessageDigest.isEqual(receivedSig, expectedSig)
    }

    fun decrypt(
        packetSeq: Int,
        responseBytes: ByteArray,
        requireValidSignature: Boolean = false
    ): ByteArray {
        val ciphertext = when (version) {
            KlapProtocolVersion.V2 -> {
                if (responseBytes.size <= SIGNATURE_LENGTH) {
                    throw KlapCryptoException(
                        "Respuesta KLAP v2 demasiado corta (${responseBytes.size} bytes)"
                    )
                }
                if (requireValidSignature && !verifyPacketSignature(packetSeq, responseBytes)) {
                    throw KlapCryptoException("Firma SHA-256 de respuesta KLAP v2 inválida")
                }
                responseBytes.copyOfRange(SIGNATURE_LENGTH, responseBytes.size)
            }
            KlapProtocolVersion.V1 -> {
                if (responseBytes.isEmpty()) {
                    throw KlapCryptoException("Respuesta KLAP v1 vacía")
                }
                responseBytes
            }
        }
        val seqBytes = intToBigEndian(packetSeq)
        val iv = ivPrefix + seqBytes
        return try {
            aesCbcDecrypt(key, iv, ciphertext)
        } catch (e: Exception) {
            throw KlapCryptoException("Error al descifrar respuesta KLAP: ${e.message}", e)
        }
    }

    fun decryptToJson(
        packetSeq: Int,
        responseBytes: ByteArray,
        requireValidSignature: Boolean = false
    ): String = String(decrypt(packetSeq, responseBytes, requireValidSignature), Charsets.UTF_8)

    companion object {
        const val SEED_LENGTH = 16
        const val SIGNATURE_LENGTH = 32

        fun normalizeEmail(email: String): String = email.trim().lowercase(Locale.ROOT)

        fun authHashV2(email: String, password: String): ByteArray {
            val userSha1 = sha1(normalizeEmail(email).toByteArray(Charsets.UTF_8))
            val passSha1 = sha1(password.toByteArray(Charsets.UTF_8))
            return sha256(userSha1, passSha1)
        }

        fun authHashV1(email: String, password: String): ByteArray {
            val userMd5 = md5(normalizeEmail(email).toByteArray(Charsets.UTF_8))
            val passMd5 = md5(password.toByteArray(Charsets.UTF_8))
            return sha256(userMd5, passMd5)
        }

        fun expectedServerHashV2(
            localSeed: ByteArray,
            remoteSeed: ByteArray,
            authHashV2: ByteArray
        ): ByteArray = sha256(localSeed, remoteSeed, authHashV2)

        fun expectedServerHashV1(
            localSeed: ByteArray,
            authHashV1: ByteArray
        ): ByteArray = sha256(localSeed, authHashV1)

        fun clientHashV2(
            remoteSeed: ByteArray,
            localSeed: ByteArray,
            authHashV2: ByteArray
        ): ByteArray = sha256(remoteSeed, localSeed, authHashV2)

        fun clientHashV1(
            remoteSeed: ByteArray,
            authHashV1: ByteArray
        ): ByteArray = sha256(remoteSeed, authHashV1)

        fun fromSeeds(
            localSeed: ByteArray,
            remoteSeed: ByteArray,
            authHash: ByteArray,
            version: KlapProtocolVersion = KlapProtocolVersion.V2
        ): KlapCipher {
            require(localSeed.size == SEED_LENGTH) { "localSeed debe tener 16 bytes" }
            require(remoteSeed.size == SEED_LENGTH) { "remoteSeed debe tener 16 bytes" }
            require(authHash.size == 32) { "authHash debe tener 32 bytes" }

            val seedMaterial = ByteArray(localSeed.size + remoteSeed.size + authHash.size)
            System.arraycopy(localSeed, 0, seedMaterial, 0, localSeed.size)
            System.arraycopy(remoteSeed, 0, seedMaterial, localSeed.size, remoteSeed.size)
            System.arraycopy(authHash, 0, seedMaterial, localSeed.size + remoteSeed.size, authHash.size)

            val lsk = sha256("lsk".toByteArray(Charsets.UTF_8), seedMaterial).copyOfRange(0, 16)
            val ivHash = sha256("iv".toByteArray(Charsets.UTF_8), seedMaterial)
            val ivPrefix = ivHash.copyOfRange(0, 12)
            val initialSeq = ByteBuffer.wrap(ivHash, 12, 4).order(ByteOrder.BIG_ENDIAN).int
            val ldk = sha256("ldk".toByteArray(Charsets.UTF_8), seedMaterial).copyOfRange(0, 28)

            return KlapCipher(
                key = lsk,
                ivPrefix = ivPrefix,
                initialSeq = initialSeq,
                sig = ldk,
                version = version
            )
        }

        fun intToBigEndian(value: Int): ByteArray =
            ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt(value).array()

        fun sha256(vararg parts: ByteArray): ByteArray {
            val md = MessageDigest.getInstance("SHA-256")
            for (part in parts) {
                md.update(part)
            }
            return md.digest()
        }

        fun sha1(input: ByteArray): ByteArray =
            MessageDigest.getInstance("SHA-1").digest(input)

        fun md5(input: ByteArray): ByteArray =
            MessageDigest.getInstance("MD5").digest(input)

        private fun aesCbcEncrypt(key: ByteArray, iv: ByteArray, plaintext: ByteArray): ByteArray {
            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
            return cipher.doFinal(plaintext)
        }

        private fun aesCbcDecrypt(key: ByteArray, iv: ByteArray, ciphertext: ByteArray): ByteArray {
            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
            return cipher.doFinal(ciphertext)
        }
    }
}

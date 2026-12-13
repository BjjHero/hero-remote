package com.miremote.app.remote

import java.io.IOException
import java.math.BigInteger
import java.security.MessageDigest
import java.security.interfaces.RSAPublicKey

// Android TV Remote v2 field numbers from androidtvremote2's polo.proto.
internal class Polo(private val frames: ProtoFrames) {
    fun requestCode() {
        val hexEncoding = proto {
            integer(1, 3) // Hexadecimal
            integer(2, 6) // Symbols
        }
        exchange(10, 11, proto {
            string(1, "atvremote")
            string(2, "Hero Remote")
        })
        exchange(20, 20, proto {
            bytes(1, hexEncoding)
            integer(3, 1) // Preferred role: input
        })
        exchange(30, 31, proto {
            bytes(1, hexEncoding)
            integer(2, 1) // Client role: input
        })
    }

    fun submitProof(proof: ByteArray) {
        val ack = exchange(40, 41, proto { bytes(1, proof) })
        // Some Polo implementations acknowledge without echoing the proof.
        val echoed = ProtoFields(ack).bytes(1)
        if (echoed != null && echoed.isNotEmpty() && !MessageDigest.isEqual(echoed, proof)) {
            throw IOException("TV returned an unexpected pairing acknowledgement")
        }
    }

    private fun exchange(request: Int, response: Int, payload: ByteArray): ByteArray {
        frames.write(proto {
            integer(1, 2) // Protocol version
            integer(2, 200) // OK
            bytes(request, payload)
        })

        val reply = frames.read()
        when (reply.integer(2)) {
            200L -> Unit
            401L -> throw TvRemoteException("TV rejected the pairing configuration", "BAD_CONFIGURATION")
            402L -> throw TvRemoteException("TV rejected the pairing code. Start pairing again.", "CODE_REJECTED")
            else -> throw IOException("TV reported a pairing error")
        }
        if (reply.integer(1) != 2L) throw IOException("Unsupported TV pairing protocol version")
        return reply.bytes(response) ?: throw IOException("Unexpected TV pairing response")
    }
}

internal class InvalidPairingCode(message: String) : IllegalArgumentException(message)

internal fun pairingProof(code: String, client: RSAPublicKey, tv: RSAPublicKey): ByteArray {
    if (!code.matches(Regex("[0-9a-fA-F]{6}"))) {
        throw InvalidPairingCode("Enter the six hexadecimal characters shown on the TV")
    }

    val digest = MessageDigest.getInstance("SHA-256")
    for (key in listOf(client, tv)) {
        digest.update(key.modulus.unsignedBytes())
        digest.update(key.publicExponent.unsignedBytes())
    }
    digest.update(code.substring(2, 4).toInt(16).toByte())
    digest.update(code.substring(4, 6).toInt(16).toByte())
    val proof = digest.digest()
    if (proof[0] != code.substring(0, 2).toInt(16).toByte()) {
        throw InvalidPairingCode("Code does not match. Check the code shown on the TV.")
    }
    return proof
}

private fun BigInteger.unsignedBytes(): ByteArray {
    val bytes = toByteArray()
    return if (bytes.size > 1 && bytes[0] == 0.toByte()) bytes.copyOfRange(1, bytes.size) else bytes
}

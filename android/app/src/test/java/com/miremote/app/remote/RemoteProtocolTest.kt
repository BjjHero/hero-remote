package com.miremote.app.remote

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.math.BigInteger
import java.security.KeyStore
import java.security.cert.CertificateException
import java.security.interfaces.RSAPublicKey
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

class RemoteProtocolTest {
    @Test fun textInsertionUsesFocusedAppAndLatestField() {
        val incoming = ByteArrayOutputStream()
        val stream = ProtoFrames(byteArrayOf().inputStream(), incoming)
        stream.write(proto { bytes(20, proto {
            bytes(1, proto { integer(1, 5) })
            bytes(2, proto { integer(1, 7) })
        }) })
        stream.write(proto { bytes(22, proto { bytes(2, proto { integer(1, 9) }) }) })
        val output = ByteArrayOutputStream()
        val session = RemoteSession(ProtoFrames((hex("050a0308ff07021200") + incoming.toByteArray()).inputStream(), output))
        repeat(4) { session.readMessage() }
        output.reset()
        val text = "Café 42 @Home!"
        session.insertText(text)
        session.typeSearchCharacter(8.toChar())
        session.typeSearchCharacter(10.toChar())
        val frames = ProtoFrames(output.toByteArray().inputStream(), ByteArrayOutputStream())
        val batch = ProtoFields(frames.read().bytes(21)!!)
        assertEquals(5L, batch.integer(1))
        assertEquals(9L, batch.integer(2))
        val edit = ProtoFields(batch.bytes(3)!!)
        assertEquals(1L, edit.integer(1))
        val field = ProtoFields(edit.bytes(2)!!)
        assertEquals(text.length.toLong(), field.integer(1))
        assertEquals(text.length.toLong(), field.integer(2))
        assertEquals(text, field.bytes(3)!!.decodeToString())
        assertEquals(67L, ProtoFields(frames.read().bytes(10)!!).integer(1))
        assertEquals(66L, ProtoFields(frames.read().bytes(10)!!).integer(1))
    }

    @Test fun unsupportedTextModeSendsNothing() {
        val output = ByteArrayOutputStream()
        val session = RemoteSession(ProtoFrames(hex("040a020803021200").inputStream(), output))
        repeat(2) { session.readMessage() }
        output.reset()
        assertEquals("NO_IME", assertThrows(TvRemoteException::class.java) { session.insertText("test") }.code)
        assertEquals(0, output.size())
    }

    @Test fun youtubeSearchUsesOneEncodedQueryAndSupportsFocusedTyping() {
        val output = ByteArrayOutputStream()
        val session = RemoteSession(ProtoFrames(hex("050a0308ff07021200").inputStream(), output))
        session.readMessage()
        session.readMessage()
        output.reset()
        assertThrows(TvRemoteException::class.java) { session.launchYouTube("  ") }
        session.launchYouTube("A+B & café?")
        session.typeSearchCharacter('z')
        val frames = ProtoFrames(output.toByteArray().inputStream(), ByteArrayOutputStream())
        assertEquals("https://www.youtube.com/results?search_query=A%2BB%20%26%20caf%C3%A9%3F",
            ProtoFields(frames.read().bytes(90)!!).bytes(1)!!.decodeToString())
        assertEquals(54L, ProtoFields(frames.read().bytes(10)!!).integer(1))
    }

    @Test fun longSeekPressAndRelease() {
        val out = ByteArrayOutputStream()
        val session = RemoteSession(ProtoFrames(InputStream.nullInputStream(), out))
        for (forward in listOf(true, false)) {
            session.seek(forward, true)
            session.seek(forward, false)
        }
        val frames = ProtoFrames(out.toByteArray().inputStream(), ByteArrayOutputStream())
        for (key in listOf(90L, 89L)) for (direction in listOf(1L, 2L)) {
            val command = ProtoFields(frames.read().bytes(10)!!)
            assertEquals(key, command.integer(1))
            assertEquals(direction, command.integer(2))
        }
    }

    @Test fun youtubeLinkAndPairingNavigationPreserveWebPressIds() {
        val output = ByteArrayOutputStream()
        val session = RemoteSession(ProtoFrames(hex("050a0308ff07021200").inputStream(), output))
        session.readMessage()
        session.readMessage()
        output.reset()
        session.sendKey(RemoteKey.RIGHT, 1)
        session.sendNavigation(RemoteKey.OK)
        session.sendKey(RemoteKey.LEFT, 2)
        session.launchYouTube()
        val frames = ProtoFrames(output.toByteArray().inputStream(), ByteArrayOutputStream())
        for (key in listOf(RemoteKey.RIGHT, RemoteKey.OK, RemoteKey.LEFT))
            assertEquals(key.code.toLong(), ProtoFields(frames.read().bytes(10)!!).integer(1))
        assertEquals("https://www.youtube.com", ProtoFields(frames.read().bytes(90)!!).bytes(1)!!.decodeToString())
        val unsupported = RemoteSession(ProtoFrames(hex("040a020803021200").inputStream(), output))
        unsupported.readMessage()
        unsupported.readMessage()
        assertThrows(TvRemoteException::class.java) { unsupported.launchYouTube() }
    }

    @Test
    fun derivesProofFromUnsignedRsaValuesAndPreservesZeroInNonce() {
        val client = rsaKey("8001", "10001")
        val tv = rsaKey("ff01", "3")
        val proof = pairingProof("0f00a5", client, tv)
        assertArrayEquals(hex("0f170cbee549f3da052f777b1d2c20a181eca3a95cb01e544fa2b97d80c6d658"), proof)
        assertThrows(InvalidPairingCode::class.java) { pairingProof("FF00A5", client, tv) }
        assertThrows(InvalidPairingCode::class.java) { pairingProof("0G00A5", client, tv) }
        assertThrows(InvalidPairingCode::class.java) { pairingProof("0F0A5", client, tv) }
        assertThrows(InvalidPairingCode::class.java) { pairingProof("0F00A5", tv, client) }
    }

    @Test
    fun framingReadsSplitFramesAndLeavesTheNextFrameIntact() {
        val payload = ByteArray(126) { 0xba.toByte() }
        val encoded = ByteArrayOutputStream()
        val writer = ProtoFrames(InputStream.nullInputStream(), encoded)
        writer.write(proto { bytes(1, payload) })
        writer.write(proto { integer(2, 300) })
        assertArrayEquals(hex("8001"), encoded.toByteArray().copyOf(2))

        val split = object : FilterInputStream(encoded.toByteArray().inputStream()) {
            override fun read(bytes: ByteArray, offset: Int, length: Int): Int =
                super.read(bytes, offset, length.coerceAtMost(1))
        }
        val reader = ProtoFrames(split, ByteArrayOutputStream())
        assertArrayEquals(payload, reader.read().bytes(1))
        assertEquals(300L, reader.read().integer(2))
    }

    @Test
    fun framingRejectsOversizedTruncatedAndMalformedFrames() {
        fun read(wire: String) = ProtoFrames(hex(wire).inputStream(), ByteArrayOutputStream()).read()
        assertThrows(IOException::class.java) { read("818004") } // 64 KiB + 1
        assertThrows(IOException::class.java) { read("ffffffffffffffffff02") }
        assertThrows(EOFException::class.java) { read("040801") }
        assertThrows(IOException::class.java) { read("020a03") } // Field overruns frame
    }

    @Test
    fun poloNegotiatesAndSendsSecretWithExpectedWireMessages() {
        val incoming = hex("07080210c8015a0008080210c801a2010008080210c801fa010008080210c801ca0200")
        val outgoing = ByteArrayOutputStream()
        val polo = Polo(ProtoFrames(incoming.inputStream(), outgoing))
        polo.requestCode()
        polo.submitProof(ByteArray(32) { it.toByte() })
        assertArrayEquals(
            hex(
                "1f080210c80152180a0961747672656d6f7465120b4865726f2052656d6f7465" +
                    "10080210c801a201080a04080310061801" +
                    "10080210c801f201080a04080310061001" +
                    "2a080210c801c202220a20000102030405060708090a0b0c0d0e0f" +
                    "101112131415161718191a1b1c1d1e1f"
            ),
            outgoing.toByteArray(),
        )
    }

    @Test
    fun poloRejectsBadStatusWrongStageAndMismatchedProofEcho() {
        fun polo(wire: String) = Polo(ProtoFrames(hex(wire).inputStream(), ByteArrayOutputStream()))
        val rejected = assertThrows(TvRemoteException::class.java) {
            polo("050802109203").submitProof(ByteArray(32))
        }
        assertEquals("CODE_REJECTED", rejected.code)
        assertThrows(IOException::class.java) { polo("08080210c801fa0100").requestCode() }
        assertThrows(IOException::class.java) { polo("0b080210c801ca02030a0101").submitProof(ByteArray(32)) }
    }

    @Test
    fun remoteNegotiatesCapabilitiesEchoesPingsAndSendsHome() {
        // Configure offers all 10 low bits, followed by SetActive, a ping, and
        // an empty RemoteStart (TV off). A later ping checks keepalive after startup.
        val incoming = hex("050a0308ff07021200044202082a03c20200044202082b")
        val outgoing = ByteArrayOutputStream()
        val remote = RemoteSession(ProtoFrames(incoming.inputStream(), outgoing))
        assertFalse(remote.readMessage())
        assertTrue(remote.readMessage())
        assertTrue(remote.readMessage())
        assertTrue(remote.readMessage())
        remote.sendKey(RemoteKey.HOME, 1)
        assertTrue(remote.readMessage())

        assertArrayEquals(
            hex(
                "1e0a1c08e704121718012201312a0961747672656d6f74653205312e302e30" +
                    "05120308e704044a02082a06520408031003044a02082b"
            ),
            outgoing.toByteArray(),
        )
    }

    @Test
    fun remoteRequiresConfigureAndSetActiveEvenIfPowerStateArrivesEarly() {
        fun session(wire: String) =
            RemoteSession(ProtoFrames(hex(wire).inputStream(), ByteArrayOutputStream()))
        assertFalse(session("03c20200").readMessage())
        assertThrows(IOException::class.java) { session("021200").readMessage() }
        assertThrows(IOException::class.java) { session("040a020801").readMessage() }
    }

    @Test
    fun remoteIsReadyAfterSetActiveWithoutWaitingForPowerState() {
        val incoming = hex("040a0208030442020837021200")
        val outgoing = ByteArrayOutputStream()
        val remote = RemoteSession(ProtoFrames(incoming.inputStream(), outgoing))
        assertFalse(remote.readMessage()) // Configure
        assertFalse(remote.readMessage()) // Ping, answered before activation
        assertTrue(remote.readMessage()) // SetActive, no RemoteStart frame follows
        assertTrue(outgoing.toByteArray().takeLast(10).toByteArray().contentEquals(hex("044a0208370412020803")))
    }

    @Test
    fun remoteCannotBecomeReadyIfSendingSetActiveFails() {
        val incoming = hex("040a020803021200")
        val outgoing = object : ByteArrayOutputStream() {
            private var flushCount = 0
            override fun flush() {
                if (++flushCount == 2) throw IOException("SetActive write failed")
            }
        }
        val remote = RemoteSession(ProtoFrames(incoming.inputStream(), outgoing))
        assertFalse(remote.readMessage())
        assertThrows(IOException::class.java) { remote.readMessage() }
    }

    @Test
    fun tvTrustRequiresThePairedPublicKeyOnControlConnections() {
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        val certificates = factory.trustManagers.filterIsInstance<X509TrustManager>().first()
            .acceptedIssuers.filter { it.publicKey is RSAPublicKey }.distinctBy { it.publicKey }
        val paired = arrayOf(certificates[0])
        val different = arrayOf(certificates[1])

        TvTrust(null).checkServerTrusted(different, "RSA")
        val pinned = TvTrust(publicKeyPin(paired[0]))
        pinned.checkServerTrusted(paired, "RSA")
        assertThrows(TvIdentityChanged::class.java) { pinned.checkServerTrusted(different, "RSA") }
        assertThrows(CertificateException::class.java) { pinned.checkServerTrusted(emptyArray(), "RSA") }
    }

    private fun rsaKey(modulus: String, exponent: String): RSAPublicKey {
        // Only the public integers are used. Small values make the proof vector easy to inspect.
        return object : RSAPublicKey {
            override fun getModulus(): BigInteger = BigInteger(modulus, 16)
            override fun getPublicExponent(): BigInteger = BigInteger(exponent, 16)
            override fun getAlgorithm(): String = "RSA"
            override fun getFormat(): String? = null
            override fun getEncoded(): ByteArray? = null
        }
    }

    private fun hex(value: String): ByteArray = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}

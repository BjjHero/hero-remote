package com.miremote.app.remote

import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLSocketFactory
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class TvTransportTest {
    @Test
    fun cancellationInterruptsAddressWaitAndAllowsRetry() {
        val connector = Executors.newSingleThreadExecutor()
        val resolver = Executors.newSingleThreadExecutor()
        val lookupStarted = CountDownLatch(1)
        val lookupFinished = CountDownLatch(1)
        val attempt = TvSocketAttempt()
        val address = InetSocketAddress(InetAddress.getLoopbackAddress(), 6467)
        try {
            attempt.task = connector.submit {
                resolveTvAddress(resolver, ::pairingTimeout) {
                    lookupStarted.countDown()
                    try {
                        CountDownLatch(1).await()
                        address
                    } finally {
                        lookupFinished.countDown()
                    }
                }
            }
            assertTrue(lookupStarted.await(2, TimeUnit.SECONDS))
            attempt.cancel()
            assertTrue(attempt.transport.tcp.isClosed)
            assertTrue(lookupFinished.await(2, TimeUnit.SECONDS))
            val retry = connector.submit<InetSocketAddress> {
                resolveTvAddress(resolver, ::pairingTimeout) { address }
            }
            assertEquals(address, retry.get(2, TimeUnit.SECONDS))
        } finally {
            attempt.cancel()
            connector.shutdownNow()
            resolver.shutdownNow()
        }
    }

    @Test
    fun cancellationClosesStalledTlsAndReleasesConnectorForRetry() {
        val connector = Executors.newSingleThreadExecutor()
        val attempt = TvSocketAttempt()
        try {
            ServerSocket(0, 2, InetAddress.getLoopbackAddress()).use { server ->
                server.soTimeout = 2_000
                val address = InetSocketAddress(server.inetAddress, server.localPort)
                attempt.task = connector.submit {
                    attempt.transport.tcp.connect(address)
                    val socket = attempt.transport.wrap(SSLSocketFactory.getDefault() as SSLSocketFactory, address)
                    socket.startHandshake()
                }
                server.accept().use { stalledPeer ->
                    stalledPeer.soTimeout = 2_000
                    assertEquals(22, stalledPeer.getInputStream().read()) // TLS handshake record
                    attempt.cancel()
                    assertTrue(attempt.transport.tcp.isClosed)
                    val retry = connector.submit {
                        Socket().use { it.connect(address, 2_000) }
                    }
                    server.accept().close()
                    retry.get(2, TimeUnit.SECONDS)
                }
            }
        } finally {
            attempt.cancel()
            connector.shutdownNow()
        }
    }

    @Test
    fun overallPairingDeadlineClosesSocketDuringStalledPoloReply() {
        val timer = Executors.newSingleThreadScheduledExecutor()
        try {
            ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
                TvTransport().use { transport ->
                    transport.tcp.connect(InetSocketAddress(server.inetAddress, server.localPort))
                    transport.tcp.soTimeout = 2_000
                    server.accept().use {
                        val polo = Polo(transport.frames(transport.tcp, timer))
                        val failure = assertThrows(TvRemoteException::class.java) {
                            withHandshakeDeadline(timer, transport.tcp, 150, ::pairingTimeout) { polo.requestCode() }
                        }
                        assertEquals("PAIRING_TIMEOUT", failure.code)
                        assertTrue(transport.tcp.isClosed)
                    }
                }
            }
        } finally {
            timer.shutdownNow()
        }
    }

    @Test
    fun cancellationClosesSocketWhilePoloAwaitsAReply() {
        val connector = Executors.newSingleThreadExecutor()
        val timer = Executors.newSingleThreadScheduledExecutor()
        val attempt = TvSocketAttempt()
        try {
            ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
                server.soTimeout = 2_000
                val transport = attempt.transport
                attempt.task = connector.submit {
                    transport.tcp.connect(InetSocketAddress(server.inetAddress, server.localPort), 2_000)
                    Polo(transport.frames(transport.tcp, timer)).requestCode()
                }
                server.accept().use { peer ->
                    peer.soTimeout = 2_000
                    val input = peer.getInputStream()
                    assertNotNull(ProtoFrames(input, peer.getOutputStream()).read().bytes(10))
                    attempt.cancel()
                    assertEquals(-1, input.read())
                    assertEquals("released", connector.submit<String> { "released" }.get(2, TimeUnit.SECONDS))
                }
            }
        } finally {
            attempt.cancel()
            connector.shutdownNow()
            timer.shutdownNow()
        }
    }

    @Test
    fun writeDeadlineClosesTransportAndNeverReplaysAnUncertainKey() {
        val timer = Executors.newSingleThreadScheduledExecutor()
        val socket = StalledWriteSocket()
        try {
            TvTransport(socket).use { transport ->
                val session = RemoteSession(transport.frames(socket, timer, writeTimeoutMillis = 150))
                val failure = assertThrows(TvRemoteException::class.java) { session.sendKey(RemoteKey.POWER, 1) }
                assertEquals("WRITE_TIMEOUT", failure.code)
                assertTrue(socket.isClosed)
                session.sendKey(RemoteKey.POWER, 1)
                assertArrayEquals(byteArrayOf(6, 0x52, 4, 8, 26, 16, 3), socket.sent.toByteArray())
            }
        } finally {
            timer.shutdownNow()
        }
    }

    private fun pairingTimeout() = TvRemoteException("TV pairing timed out", "PAIRING_TIMEOUT")

    private class StalledWriteSocket : Socket() {
        val sent = ByteArrayOutputStream()
        private val closed = CountDownLatch(1)

        override fun getInputStream() = byteArrayOf().inputStream()

        override fun getOutputStream() = object : OutputStream() {
            override fun write(value: Int) = sent.write(value)

            override fun flush() {
                check(closed.await(2, TimeUnit.SECONDS)) { "The write deadline did not close the socket" }
                throw SocketException("Socket closed")
            }
        }

        override fun close() {
            super.close()
            closed.countDown()
        }
    }
}

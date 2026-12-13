package com.miremote.app.remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.Closeable
import java.io.IOException
import java.net.SocketTimeoutException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

class HandshakeDeadlineTest {
    @Test
    fun closesBlockedHandshakeAndReportsTheStageThatTimedOut() {
        val timer = ScheduledThreadPoolExecutor(1)
        val closed = CountDownLatch(1)
        val transport = Closeable { closed.countDown() }

        try {
            val failure = assertThrows(TvRemoteException::class.java) {
                withHandshakeDeadline(timer, transport, 30, ::activationTimeout) {
                    assertTrue("watchdog must close the blocked transport", closed.await(2, TimeUnit.SECONDS))
                    throw IOException("socket closed")
                }
            }
            assertEquals("REMOTE_ACTIVATION_TIMEOUT", failure.code)
        } finally {
            timer.shutdownNow()
        }
    }

    @Test
    fun mapsSocketReadTimeoutAndCancelsWatchdogsForCompletedExchanges() {
        val timer = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
        val closed = CountDownLatch(1)
        val transport = Closeable { closed.countDown() }

        try {
            val failure = assertThrows(TvRemoteException::class.java) {
                withHandshakeDeadline(timer, transport, 2_000, ::activationTimeout) {
                    throw SocketTimeoutException()
                }
            }
            assertEquals("REMOTE_ACTIVATION_TIMEOUT", failure.code)
            val ready = withHandshakeDeadline(timer, transport, 2_000, ::activationTimeout) { true }
            assertTrue(ready)
            assertTrue(timer.queue.isEmpty())
            assertFalse(closed.await(0, TimeUnit.MILLISECONDS))
        } finally {
            timer.shutdownNow()
        }
    }

    private fun activationTimeout() =
        TvRemoteException("TV did not activate the remote.", "REMOTE_ACTIVATION_TIMEOUT")
}

package com.miremote.app.remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RemoteConnectionLifecycleTest {
    @Test
    fun newPairingDefersTheFirstDialAndRetriesExplicitCertificateRejections() {
        val lifecycle = RemoteConnectionLifecycle()
        val request = lifecycle.start("tv", afterPairing = true)

        assertTrue(request.initialDelayMillis > 0)
        assertTrue(lifecycle.isCurrent(request))
        repeat(3) { assertTrue(request.retryRejectedCertificate()) }
        assertFalse(request.retryRejectedCertificate())
        assertEquals(listOf(1L, 2L, 4L, 8L, 15L, 15L), List(6) { request.nextRetryDelaySeconds() })
    }

    @Test
    fun successfulAuthenticationClearsPairingGraceAndResetsBackoff() {
        val request = RemoteConnectionLifecycle().start("tv", afterPairing = true)
        request.nextRetryDelaySeconds()
        assertTrue(request.retryRejectedCertificate())

        request.connected()

        assertFalse(request.retryRejectedCertificate())
        assertEquals(1L, request.nextRetryDelaySeconds())
    }

    @Test
    fun cancelledOrSupersededAttemptsCannotRestoreAnOldSessionAtTheSameAddress() {
        val lifecycle = RemoteConnectionLifecycle()
        val pairing = lifecycle.start("tv", afterPairing = true)
        lifecycle.stop()
        assertFalse(lifecycle.isCurrent(pairing))

        val manual = lifecycle.start("tv", afterPairing = false)
        assertFalse(lifecycle.isCurrent(pairing))
        assertTrue(lifecycle.isCurrent(manual))
        assertEquals(0L, manual.initialDelayMillis)
        assertFalse(manual.retryRejectedCertificate())
    }
}

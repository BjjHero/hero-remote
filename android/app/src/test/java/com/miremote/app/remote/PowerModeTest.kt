package com.miremote.app.remote

import org.junit.Assert.*
import org.junit.Test

class PowerModeTest {
    @Test fun modeControlsRecoveryAndBoundedBackoff() {
        assertEquals(PowerMode.Balanced, PowerMode.parse(null))
        assertEquals(PowerMode.Balanced, PowerMode.parse("missing"))
        for (mode in PowerMode.entries) {
            assertEquals(mode, PowerMode.parse(mode.name))
            val request = RemoteConnectionLifecycle.Request("tv", false)
            val delays = List(30) { mode.retrySeconds(request.nextRetryDelaySeconds(mode.retryCap), true, false) }
            assertEquals(mode.retryCap, delays.last())
            assertTrue(delays.zipWithNext().all { (a,b) -> a <= b })
            assertTrue(mode.retrySeconds(1,true,true) * 1000 >= mode.settleMs)
            request.connected()
            assertEquals(1L,request.nextRetryDelaySeconds(mode.retryCap))
        }
        assertEquals(45L,PowerMode.Saver.retrySeconds(1,false,false))
    }

    @Test fun fallbackDoesNotRestartGraceAndDisabledWifiIsImmediate() {
        for (mode in PowerMode.entries) {
            val policy = FallbackPolicy()
            policy.unavailable(0,true,mode.graceMs)
            policy.unavailable(500,true,mode.graceMs)
            assertEquals(mode.graceMs-500,policy.remaining(500))
            assertFalse(policy.allowed(mode.graceMs,"a","b",true,true))
            assertTrue(policy.allowed(mode.graceMs,"a","a",true,true))
            policy.retry(10000, mode.btRetryMs)
            assertEquals(mode.btRetryMs, policy.remaining(10000))
            policy.recovered()
            policy.unavailable(11000,false,mode.graceMs)
            assertEquals(0L,policy.remaining(11000))
        }
    }

    @Test fun sessionCountersRejectDuplicatesAndResetOnHandoff() {
        val stats = SessionStats()
        assertNull(stats.age(0))
        stats.connected(100)
        assertTrue(stats.accept(3))
        assertFalse(stats.accept(3))
        assertFalse(stats.accept(1))
        stats.sent(3591000)
        assertEquals(3591L,stats.lastSendUs)
        assertEquals(3L,stats.age(3290))
        stats.interrupted(3300)
        stats.retry()
        assertEquals(1,stats.attempts)
        stats.connected(4000)
        assertEquals(0,stats.attempts)
        assertEquals(1L,stats.lastLoss(4300))
        assertNull(stats.lastSendUs)
        assertTrue(stats.accept(1))
    }
}

package com.miremote.app.remote

import org.junit.Assert.*
import org.junit.Test

class FallbackPolicyTest {
    private val policy = FallbackPolicy()
    private fun allowed(now: Long) = policy.allowed(now, "tv", "tv", true, true)

    @Test fun debounceLossAndRetryWithoutResettingOnEverySocketFailure() {
        policy.unavailable(100, true)
        policy.unavailable(1100, true)
        assertFalse(allowed(3099))
        assertTrue(allowed(3100))
        policy.retry(4000)
        assertFalse(allowed(18999))
        assertTrue(allowed(19000))
        policy.recovered()
        assertFalse(allowed(99999))
    }

    @Test fun disabledWifiIsImmediateButOnlyForMatchingForegroundTv() {
        policy.unavailable(0, false)
        assertTrue(allowed(0))
        assertFalse(policy.allowed(0, "other", "tv", true, true))
        assertFalse(policy.allowed(0, "tv", null, true, true))
        assertFalse(policy.allowed(0, "tv", "tv", false, true))
        assertFalse(policy.allowed(0, "tv", "tv", true, false))
    }
}

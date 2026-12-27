package com.miremote.app.remote

// All times use elapsedRealtime. Repeated Wi-Fi failures must not restart the grace period.
internal class FallbackPolicy {
    private var due: Long? = null
    fun unavailable(now: Long, wifiEnabled: Boolean, graceMs: Long = 3000) {
        if (due == null) due = now + if (wifiEnabled) graceMs else 0
    }
    fun recovered() { due = null }
    fun retry(now: Long, delayMs: Long = 15000) { due = now + delayMs }
    fun remaining(now: Long) = ((due ?: now) - now).coerceAtLeast(0L)
    fun allowed(now: Long, host: String?, savedHost: String?, foreground: Boolean, enabled: Boolean) =
        enabled && foreground && host != null && host == savedHost && due?.let { now >= it } == true
}

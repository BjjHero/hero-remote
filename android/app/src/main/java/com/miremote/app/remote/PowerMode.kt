package com.miremote.app.remote

internal enum class PowerMode(val graceMs: Long, val retryCap: Long, val settleMs: Long, val btRetryMs: Long) {
    Performance(1500, 10, 5000, 10000),
    Balanced(3000, 20, 12000, 20000),
    Saver(5000, 45, 30000, 45000);

    fun retrySeconds(base: Long, foreground: Boolean, onBluetooth: Boolean): Long {
        val delay = (if (this == Saver) base * 2 else base).coerceAtMost(retryCap)
        return when {
            onBluetooth -> maxOf(delay, settleMs / 1000)
            !foreground && this != Performance -> maxOf(delay, retryCap)
            else -> delay
        }
    }

    companion object {
        fun parse(value: String?) = entries.firstOrNull { it.name == value } ?: Balanced
    }
}

// Single worker owns the counters. No command contents, host names or identifiers are logged.
internal class SessionStats {
    private var since: Long? = null
    private var interruption: Long? = null
    var attempts = 0
        private set
    var lastPress = 0
        private set
    var lastSendUs: Long? = null
        private set
    fun connected(now: Long) {
        since = now
        attempts = 0
        lastPress = 0
        lastSendUs = null
    }
    fun interrupted(now: Long) { interruption = now }
    fun retry() { attempts++ }
    fun age(now: Long) = since?.let { (now - it).coerceAtLeast(0) / 1000 }
    fun lastLoss(now: Long) = interruption?.let { (now - it).coerceAtLeast(0) / 1000 }
    fun accept(id: Int): Boolean {
        if (id <= lastPress) return false
        lastPress = id
        return true
    }
    fun sent(nanos: Long) { lastSendUs = nanos.coerceAtLeast(0) / 1000 }
}

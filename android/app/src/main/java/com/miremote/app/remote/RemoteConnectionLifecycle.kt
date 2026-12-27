package com.miremote.app.remote

// Owned by the connection-state worker. A request also identifies results
// from its asynchronous socket attempts, including when the address is reused.
internal class RemoteConnectionLifecycle {
    var current: Request? = null
        private set

    fun start(host: String, afterPairing: Boolean): Request {
        return Request(host, afterPairing).also { current = it }
    }

    fun stop() {
        current = null
    }

    fun isCurrent(request: Request): Boolean = current === request

    class Request(val host: String, afterPairing: Boolean) {
        // Give the remote service time to apply its new trust entry after Polo closes.
        val initialDelayMillis = if (afterPairing) 750L else 0L
        private var pairingRetries = if (afterPairing) 3 else 0
        private var retryDelaySeconds = 1L

        fun retryRejectedCertificate(): Boolean {
            if (pairingRetries == 0) return false
            pairingRetries--
            return true
        }

        fun nextRetryDelaySeconds(cap: Long = 15): Long {
            val delay = retryDelaySeconds.coerceAtMost(cap)
            retryDelaySeconds = (delay * 2).coerceAtMost(cap)
            return delay
        }

        fun connected() {
            pairingRetries = 0
            retryDelaySeconds = 1
        }
    }
}

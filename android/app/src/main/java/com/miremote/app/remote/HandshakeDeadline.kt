package com.miremote.app.remote

import java.io.Closeable
import java.net.SocketTimeoutException
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

// SO_TIMEOUT bounds individual reads. Closing the transport also bounds a
// handshake whose peer drip-feeds bytes or stops reading the client's replies.
internal fun <T> withHandshakeDeadline(
    timer: ScheduledExecutorService,
    transport: Closeable,
    timeoutMillis: Long,
    timeout: () -> TvRemoteException,
    exchange: () -> T,
): T {
    val finished = AtomicBoolean()
    val watchdog = timer.schedule({
        if (finished.compareAndSet(false, true)) runCatching { transport.close() }
    }, timeoutMillis, TimeUnit.MILLISECONDS)
    return try {
        val result = exchange()
        if (!finished.compareAndSet(false, true)) throw timeout()
        result
    } catch (exception: Exception) {
        val expired = !finished.compareAndSet(false, true)
        if (exception !is TvRemoteException && (expired || exception is SocketTimeoutException)) {
            throw timeout()
        }
        throw exception
    } finally {
        watchdog.cancel(false)
    }
}

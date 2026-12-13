package com.miremote.app.remote

import java.io.Closeable
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketException
import java.util.concurrent.Future
import java.util.concurrent.ScheduledExecutorService
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

internal class TvTransport(val tcp: Socket = Socket()) : Closeable {
    private var tls: SSLSocket? = null

    fun wrap(factory: SSLSocketFactory, address: InetSocketAddress): SSLSocket {
        val socket = factory.createSocket(tcp, address.hostString, address.port, true) as SSLSocket
        synchronized(this) {
            if (!tcp.isClosed) {
                tls = socket
                return socket
            }
        }
        runCatching { socket.close() }
        throw SocketException("TV connection closed")
    }

    fun frames(socket: Socket, timer: ScheduledExecutorService, writeTimeoutMillis: Long = 3_000) =
        ProtoFrames(socket.inputStream, socket.outputStream) { write ->
            withHandshakeDeadline(timer, tcp, writeTimeoutMillis, {
                TvRemoteException("The TV stopped accepting data. Check the TV and Wi-Fi.", "WRITE_TIMEOUT")
            }, write)
        }

    override fun close() {
        // Closing the underlying TCP socket first unblocks TLS reads and writes,
        // including providers that try to write a TLS alert during close.
        runCatching { tcp.close() }
        val socket = synchronized(this) { tls.also { tls = null } }
        runCatching { socket?.close() }
    }
}

// The state worker owns the attempt and assigns its task before handling cancellation.
internal class TvSocketAttempt(val transport: TvTransport = TvTransport()) {
    var task: Future<*>? = null

    fun cancel() {
        task?.cancel(true)
        transport.close()
    }
}

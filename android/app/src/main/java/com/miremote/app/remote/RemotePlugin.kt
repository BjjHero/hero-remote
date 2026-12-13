package com.miremote.app.remote

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.miremote.app.BuildConfig
import java.io.Closeable
import java.io.EOFException
import java.net.InetSocketAddress
import java.net.ConnectException
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLSocket

@CapacitorPlugin(name = "Remote")
class RemotePlugin : Plugin() {
    // All pairing and connection state changes are serialized on this executor.
    private val worker = ScheduledThreadPoolExecutor(1).apply {
        removeOnCancelPolicy = true
        executeExistingDelayedTasksAfterShutdownPolicy = false
    }
    private val reader = Executors.newSingleThreadExecutor()
    private val connector = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    private val deadlines = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    private val resolver = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    private val tls by lazy { TvTls(context.applicationContext) }
    private val discoveryHandler = Handler(Looper.getMainLooper())
    private val discovery = lazy {
        TvDiscovery(NsdTvDiscovery(context.applicationContext, discoveryHandler)) { delay, action ->
            val timeout = Runnable { action() }
            discoveryHandler.postDelayed(timeout, delay)
            Closeable { discoveryHandler.removeCallbacks(timeout) }
        }
    }
    private var discovered: DiscoveryResults? = null
    private var pairing: PairingAttempt? = null
    private var remote: ActiveRemote? = null
    private val lifecycle = RemoteConnectionLifecycle()
    private var reconnect: ScheduledFuture<*>? = null
    private var attempt: TvSocketAttempt? = null
    @Volatile private var connectionState = ConnectionState("disconnected", 0)

    @PluginMethod
    fun discoverDevices(call: PluginCall) {
        val id = call.getString("scanId")?.takeIf(String::isNotBlank)
            ?: return call.reject("A device scan ID is required", "DISCOVERY_ERROR")
        discoveryHandler.post {
            if (!discovery.value.isRunning) discovered = null
            val scan = DiscoveryResults(id)
            discovery.value.start(id, update = { devices ->
                discovered = scan
                notifyListeners("discoveryChanged", scan.snapshot(devices))
            }) { result ->
                result.fold({ devices ->
                    discovered = scan
                    call.resolve(scan.snapshot(devices))
                }, { error ->
                    val failure = error as DiscoveryException
                    if (discovered === scan) discovered = null
                    call.reject(failure.message, failure.code)
                })
            }
        }
    }

    @PluginMethod
    fun cancelDiscovery(call: PluginCall) {
        val id = call.getString("scanId")?.takeIf(String::isNotBlank)
            ?: return call.reject("A device scan ID is required", "DISCOVERY_ERROR")
        discoveryHandler.post {
            if (discovery.isInitialized()) discovery.value.cancel(id)
            if (discovered?.id == id) discovered = null
            call.resolve()
        }
    }

    @PluginMethod
    fun selectDiscoveredDevice(call: PluginCall) {
        discoveryHandler.post {
            val id = call.getString("scanId")
            val index = call.getInt("deviceId")
            val device = discovered?.takeIf { it.id == id }?.devices?.get(index)
                ?: return@post call.reject("This result is no longer available. Discover devices again.", "DISCOVERY_EXPIRED")
            val savedHost = call.getString("lastSavedHost")?.trim()?.lowercase(Locale.ROOT)
            resolveOnWorker(call, "Could not check the TV’s saved pairing") {
                val target = selectDiscoveredTarget(
                    device.addresses, lifecycle.current?.host, savedHost, tls::hasSavedTv,
                ) ?: throw TvRemoteException("No TV address is available", "HOST_REQUIRED")
                JSObject().put("host", target.host).put("action", target.action)
            }
        }
    }

    @PluginMethod
    fun getAppVersion(call: PluginCall) {
        @Suppress("DEPRECATION")
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        call.resolve(JSObject().put("version", info.versionName))
    }

    @PluginMethod
    fun probe(call: PluginCall) {
        val host = call.getString("host")?.trim()
        if (host.isNullOrEmpty()) {
            call.reject("TV address is required")
            return
        }

        Thread {
            val result = JSObject()
            result.put("host", host)
            result.put("remoteAvailable", checkPort(host, TV_REMOTE_PORT))
            result.put("pairingAvailable", checkPort(host, 6467))
            call.resolve(result)
        }.start()
    }

    @PluginMethod
    fun beginPairing(call: PluginCall) = executeOnWorker(call) {
        val host = try {
            requireHost(call)
        } catch (exception: TvRemoteException) {
            return@executeOnWorker call.reject(exception.message, exception.code)
        }
        clearPairing()
        stopRemote()
        publishConnection("disconnected")
        val current = PairingAttempt(host, call.getString("pairingId"))
        pairing = current
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Starting secure pairing on port 6467")
        runPairingExchange(current, call, "Could not start pairing with the TV", 25_000, {
            val transport = current.connection.transport
            val socket = tls.openPairing(host, transport, deadlines, resolver)
            PendingPairing(socket, Polo(transport.frames(socket, deadlines)).apply { requestCode() })
        }) { ready ->
            current.ready = ready
            current.expiry = worker.schedule({
                clearPairing("The TV pairing code expired.", "PAIRING_EXPIRED")
                notifyListeners("pairingExpired", JSObject().put("pairingId", current.id))
            }, 90, TimeUnit.SECONDS)
            call.resolve()
        }
    }

    @PluginMethod
    fun finishPairing(call: PluginCall) = executeOnWorker(call) {
        val current = pairing
        val ready = current?.ready
        if (current == null || ready == null || current.id != call.getString("pairingId")) {
            return@executeOnWorker call.reject("Start pairing to request a TV code", "PAIRING_EXPIRED")
        }
        if (current.call != null) return@executeOnWorker call.reject("Pairing is already in progress", "PAIRING_BUSY")
        val code = call.getString("code").orEmpty().trim()
        runPairingExchange(current, call, "Pairing failed. Start pairing again.", 8_000, {
            val session = ready.socket.session
            val tvCertificate = session.peerCertificates.first() as X509Certificate
            val client = session.localCertificates.first().publicKey as RSAPublicKey
            val tv = tvCertificate.publicKey as RSAPublicKey
            ready.polo.submitProof(pairingProof(code, client, tv))
            tvCertificate
        }) { certificate ->
            tls.saveTv(current.host, certificate)
            if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Pairing acknowledged and TV identity stored")
            clearPairing()
            if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Pairing transport closed. Scheduling authenticated remote.")
            startRemote(current.host, afterPairing = true)
            call.resolve(connectionState.json())
        }
    }

    // Every exchange has an independent overall deadline. Only the worker can
    // accept a result, so a cancelled attempt cannot save a pin or start a remote.
    private fun <T> runPairingExchange(
        current: PairingAttempt, call: PluginCall, fallback: String, timeoutMillis: Long,
        exchange: () -> T, complete: (T) -> Unit,
    ) {
        current.call = call
        current.connection.task = connector.submit {
            val result = runCatching {
                withHandshakeDeadline(deadlines, current.connection.transport.tcp, timeoutMillis, {
                    TvRemoteException("TV pairing timed out. Start pairing again.", "PAIRING_TIMEOUT")
                }, exchange)
            }
            try {
                worker.execute {
                    if (pairing !== current) return@execute
                    current.call = null
                    current.connection.task = null
                    try {
                        complete(result.getOrThrow())
                    } catch (error: Throwable) {
                        if (error !is InvalidPairingCode) clearPairing()
                        rejectCall(call, error, fallback)
                    }
                }
            } catch (_: RejectedExecutionException) {
                current.connection.transport.close()
            }
        }
    }

    @PluginMethod
    fun connectRemote(call: PluginCall) = runOnWorker(
        call, "Could not open the paired TV connection", returnConnection = true,
    ) {
        val host = requireHost(call)
        val retry = call.getBoolean("retry", false) == true && connectionState.state == "reconnecting"
        if (host == lifecycle.current?.host && !retry) return@runOnWorker
        clearPairing()
        startRemote(host)
    }

    private fun startRemote(host: String, afterPairing: Boolean = false) {
        stopRemote()
        val request = lifecycle.start(host, afterPairing)
        publishConnection("connecting")
        reconnect = worker.schedule({ connectToTv(request) }, request.initialDelayMillis, TimeUnit.MILLISECONDS)
    }

    @PluginMethod
    fun getConnectionState(call: PluginCall) = call.resolve(connectionState.json())

    private fun connectToTv(request: RemoteConnectionLifecycle.Request) {
        if (!lifecycle.isCurrent(request)) return
        reconnect = null
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Starting authenticated remote connection attempt")
        val current = TvSocketAttempt()
        attempt = current
        current.task = connector.submit {
            val result = runCatching { openRemote(request.host, current.transport) }
                .onFailure { current.transport.close() }
            try {
                worker.execute { finishRemoteAttempt(request, current, result) }
            } catch (_: RejectedExecutionException) {
                current.transport.close()
            }
        }
    }

    private fun finishRemoteAttempt(
        request: RemoteConnectionLifecycle.Request, current: TvSocketAttempt, result: Result<ActiveRemote>,
    ) {
        if (!lifecycle.isCurrent(request) || attempt !== current) {
            current.transport.close()
            return
        }
        attempt = null
        val connection = result.getOrElse { exception ->
            handleRemoteFailure(request, exception)
            return
        }
        remote = connection
        reader.execute { readRemote(connection) }
        request.connected()
        publishConnection("connected", sessionId = connection.id)
    }

    private fun handleRemoteFailure(request: RemoteConnectionLifecycle.Request, exception: Throwable) {
        if (BuildConfig.DEBUG) Log.w(REMOTE_LOG_TAG, "Remote connection attempt failed: ${failureCode(exception)}")
        when {
            exception is TvRemoteException && exception.code in TERMINAL_ERRORS ->
                connectionFailed(exception.message, exception.code)
            exception is Error ->
                connectionFailed("Android could not start the remote connection. Try again.")
            generateSequence(exception) { it.cause }.any { it is TvIdentityChanged } ->
                connectionFailed("TV identity changed. Pair the TV again.", "TV_IDENTITY_CHANGED")
            tvRejectedClientCertificate(exception) -> {
                if (request.retryRejectedCertificate()) {
                    scheduleReconnect("Waiting for the TV to apply the new pairing.")
                } else {
                    connectionFailed("TV rejected the saved pairing. Pair the TV again.", "PAIRING_REJECTED")
                }
            }
            else -> scheduleReconnect(connectionErrorMessage(exception))
        }
    }

    private fun openRemote(host: String, transport: TvTransport): ActiveRemote {
        val socket = tls.openRemote(host, transport, deadlines, resolver)
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Waiting for remote Configure and SetActive")
        val session = RemoteSession(transport.frames(socket, deadlines)) { message ->
            if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, message)
        }
        withHandshakeDeadline(deadlines, transport.tcp, 8_000, {
            TvRemoteException(
                "Port 6466 authenticated, but the TV did not activate the remote. Wake the TV or update Android TV Remote Service.",
                "REMOTE_ACTIVATION_TIMEOUT",
            )
        }) {
            while (!session.readMessage()) {
                // Acknowledge configuration and answer any pings until the TV activates the keys.
            }
        }
        socket.soTimeout = 20_000
        return ActiveRemote(transport, session)
    }

    @PluginMethod
    fun sendKey(call: PluginCall) = runOnWorker(call, "The key could not be sent") {
        val connection = remote?.takeIf { it.id == call.getString("sessionId") }
            ?: throw TvRemoteException("The TV connection is unavailable", "DISCONNECTED")
        val key = RemoteKey.entries.firstOrNull { it.name == call.getString("key") }
            ?: throw TvRemoteException("Unknown remote key", "INVALID_KEY")
        val pressId = call.getInt("pressId")?.takeIf { it > 0 }
            ?: throw TvRemoteException("Invalid key press", "INVALID_KEY")
        try {
            connection.session.sendKey(key, pressId)
        } catch (exception: Exception) {
            connectionLost(connection, exception)
            throw exception
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) = runOnWorker(
        call, "Could not close the TV connection", returnConnection = true,
    ) {
        clearPairing()
        stopRemote()
        publishConnection("disconnected")
    }

    override fun handleOnStop() {
        stopDiscovery()
        super.handleOnStop()
    }

    private fun stopDiscovery() {
        discoveryHandler.post {
            if (discovery.isInitialized()) discovery.value.cancel()
            discovered = null
        }
    }

    override fun handleOnDestroy() {
        stopDiscovery()
        worker.execute {
            clearPairing()
            stopRemote()
            connector.shutdownNow()
            reader.shutdownNow()
            deadlines.shutdownNow()
            resolver.shutdownNow()
        }
        worker.shutdown()
        super.handleOnDestroy()
    }

    private fun runOnWorker(
        call: PluginCall, fallback: String, returnConnection: Boolean = false, action: () -> Unit,
    ) = resolveOnWorker(call, fallback) {
        action()
        if (returnConnection) connectionState.json() else null
    }

    private fun executeOnWorker(call: PluginCall, action: () -> Unit) {
        try {
            worker.execute { action() }
        } catch (_: RejectedExecutionException) {
            call.reject("Remote is closing", "DISCONNECTED")
        }
    }

    private fun resolveOnWorker(
        call: PluginCall, fallback: String, action: () -> JSObject?,
    ) = executeOnWorker(call) {
        try {
            val result = action()
            if (result == null) call.resolve() else call.resolve(result)
        } catch (error: Exception) {
            rejectCall(call, error, fallback)
        }
    }

    private fun rejectCall(call: PluginCall, error: Throwable, fallback: String) {
        when (error) {
            is InvalidPairingCode -> call.reject(error.message, "INVALID_CODE")
            is TvRemoteException -> call.reject(error.message, error.code)
            is SocketTimeoutException -> call.reject("TV did not respond in time. Try again.", "TIMEOUT")
            is EOFException -> call.reject("TV closed the connection. Try connecting or pairing again.", "DISCONNECTED")
            else -> call.reject(fallback, "TV_ERROR")
        }
    }

    private fun readRemote(connection: ActiveRemote) {
        try {
            while (true) connection.session.readMessage()
        } catch (exception: Exception) {
            try {
                worker.execute { connectionLost(connection, exception) }
            } catch (_: RejectedExecutionException) {
                // Bridge destruction already scheduled the socket close.
            }
        }
    }

    private fun connectionLost(connection: ActiveRemote, exception: Exception) {
        if (remote !== connection) return
        if (BuildConfig.DEBUG) Log.w(REMOTE_LOG_TAG, "Remote session lost: ${failureCode(exception)}")
        closeRemote()
        if (tvRejectedClientCertificate(exception)) {
            connectionFailed("TV rejected the saved pairing. Pair the TV again.", "PAIRING_REJECTED")
        } else {
            scheduleReconnect(connectionErrorMessage(exception))
        }
    }

    private fun scheduleReconnect(message: String) {
        val request = lifecycle.current ?: return
        val delay = request.nextRetryDelaySeconds()
        publishConnection("reconnecting", message)
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Retrying remote connection in ${delay}s")
        reconnect = worker.schedule({ connectToTv(request) }, delay, TimeUnit.SECONDS)
    }

    private fun connectionFailed(message: String?, code: String? = null) {
        val host = lifecycle.current?.host
        stopRemote()
        publishConnection("disconnected", message, host = host, code = code)
    }

    private fun publishConnection(
        state: String, message: String? = null, sessionId: String? = null,
        host: String? = lifecycle.current?.host, code: String? = null,
    ) {
        val next = ConnectionState(state, connectionState.revision + 1, message, sessionId, host, code)
        connectionState = next
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Remote state=$state revision=${next.revision}")
        notifyListeners("connectionChanged", next.json())
    }

    private fun stopRemote() {
        lifecycle.stop()
        reconnect?.cancel(false)
        reconnect = null
        attempt?.cancel()
        attempt = null
        closeRemote()
    }

    private fun clearPairing(message: String = "Pairing cancelled", code: String = "PAIRING_CANCELLED") {
        val current = pairing ?: return
        pairing = null
        current.expiry?.cancel(false)
        current.connection.cancel()
        current.call?.reject(message, code)
    }

    private fun closeRemote() {
        remote?.transport?.close()
        remote = null
    }

    private fun requireHost(call: PluginCall): String =
        call.getString("host")?.trim()?.lowercase(Locale.ROOT)?.takeIf { it.isNotEmpty() }
            ?: throw TvRemoteException("TV address is required", "HOST_REQUIRED")

    private fun checkPort(host: String, port: Int): Boolean =
        try {
            Socket().use { it.connect(InetSocketAddress(host, port), 3_000) }
            true
        } catch (_: Exception) {
            false
        }

    private class PairingAttempt(val host: String, val id: String?) {
        val connection = TvSocketAttempt()
        var ready: PendingPairing? = null
        var call: PluginCall? = null
        var expiry: ScheduledFuture<*>? = null
    }
    private data class PendingPairing(val socket: SSLSocket, val polo: Polo)
    private class DiscoveryResults(val id: String) {
        private var revision = 0L
        private var nextId = 0
        var devices = emptyMap<Int, DiscoveredTv>()
            private set

        fun snapshot(updated: List<DiscoveredTv>): JSObject {
            val retainedIds = devices.entries.associate { (id, device) -> device.addresses to id }
            devices = updated.associateBy { device -> retainedIds[device.addresses] ?: nextId++ }
            val rows = JSArray()
            devices.forEach { (id, device) ->
                rows.put(JSObject().apply {
                    put("id", id)
                    put("name", device.name)
                    put("addresses", JSArray(device.addresses))
                    put("port", device.port)
                    put("serviceType", TV_SERVICE_TYPE)
                })
            }
            return JSObject().put("scanId", id).put("revision", ++revision).put("devices", rows)
        }
    }
    private data class ConnectionState(
        val state: String, val revision: Long, val message: String? = null, val sessionId: String? = null,
        val host: String? = null, val code: String? = null,
    ) {
        fun json() = JSObject().apply {
            put("state", state)
            put("revision", revision)
            message?.let { put("message", it) }
            sessionId?.let { put("sessionId", it) }
            host?.let { put("host", it) }
            code?.let { put("code", it) }
        }
    }
    private class ActiveRemote(val transport: TvTransport, val session: RemoteSession) {
        val id: String = UUID.randomUUID().toString()
    }

    private companion object {
        val TERMINAL_ERRORS = setOf("PAIRING_REQUIRED", "REMOTE_NO_CLIENT_CERT", "REMOTE_NO_KEYS")
    }
}
private fun failureCode(exception: Throwable): String =
    when {
        tvRejectedClientCertificate(exception) -> "CLIENT_CERTIFICATE_REJECTED"
        generateSequence<Throwable>(exception) { it.cause }.any { it is TvIdentityChanged } -> "TV_IDENTITY_CHANGED"
        exception is TvRemoteException -> exception.code
        else -> exception.javaClass.simpleName
    }

private fun connectionErrorMessage(exception: Throwable): String = when (exception) {
    is TvRemoteException -> exception.message ?: "The TV did not accept the remote session."
    is ConnectException -> "Could not reach port 6466. Check the TV address and Wi-Fi."
    is UnknownHostException -> "TV address could not be resolved. Check the IP address in Settings."
    is EOFException -> "TV closed the remote connection. If this repeats, pair the TV again."
    is SocketTimeoutException -> "The remote connection stopped responding. Check the TV and Wi-Fi."
    else -> "Could not open the TV remote session. Check that Android TV Remote Service is running."
}

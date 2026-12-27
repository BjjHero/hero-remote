package com.miremote.app.remote

import android.os.Handler
import androidx.activity.result.ActivityResult
import com.getcapacitor.annotation.ActivityCallback
import com.miremote.app.KeyboardService
import com.miremote.app.BluetoothFallback
import com.miremote.app.PairingControls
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
import java.io.IOException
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
    @PluginMethod
    fun openBluetooth(call: PluginCall) {
        if (android.os.Build.VERSION.SDK_INT < 28) {
            call.reject("Bluetooth remote requires Android 9 or later.")
            return
        }
        executeOnWorker(call) {
            if (bluetooth != null || choosing) {
                call.reject("Bluetooth is already active")
                return@executeOnWorker
            }
            links.migrate(call.getString("savedHost"))
            choosing = true
            releaseBluetooth()
            val host = lifecycle.current?.host
            val controls = PairingControls(
                available = { host != null && connectionState.host == host && connectionState.state == "connected" },
                press = { key, done ->
                    try {
                        worker.execute {
                            val active = remote
                            val sent = if (choosing && active != null && host != null && lifecycle.current?.host == host) {
                                try {
                                    active.session.sendNavigation(key)
                                    true
                                } catch (error: Exception) {
                                    connectionLost(active, error)
                                    false
                                }
                            } else false
                            discoveryHandler.post { done(sent) }
                        }
                    } catch (_: RejectedExecutionException) { done(false) }
                }
            )
            val intent = android.content.Intent(activity, com.miremote.app.KeyboardActivity::class.java)
                .putExtras(android.os.Bundle().apply { putBinder("navigation", controls) })
                .putExtra("reconnect", call.getBoolean("reconnect", false) == true)
            discoveryHandler.post {
                try {
                    startActivityForResult(call, intent, "bluetoothResult")
                } catch (_: Exception) {
                    choosing = false
                    call.reject("Cannot open Bluetooth setup")
                }
            }
        }
    }

    private var bluetooth: KeyboardService? = null

    @ActivityCallback
    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun bluetoothResult(call: PluginCall?, result: ActivityResult) {
        val service = (result.data?.extras?.getBinder("session") as? KeyboardService.LocalBinder)?.service
        if (service == null || call == null) {
            choosing = false
            service?.stopSelf()
            val reason = result.data?.getStringExtra("connectionError")
            if (reason != null) call?.reject(reason) else call?.resolve()
            return
        }
        runOnWorker(call, "Bluetooth connection lost", returnConnection = true) {
            choosing = false
            if (!service.connected) {
                service.stopSelf()
                throw TvRemoteException("Bluetooth connection lost", "DISCONNECTED")
            }
            val host = if (call.getBoolean("separate", false) == true) null
                else lifecycle.current?.host ?: call.getString("savedHost")
            val address = service.deviceAddress ?: throw TvRemoteException("Bluetooth disconnected", "DISCONNECTED")
            val id = links.link(address, host)
            clearPairing()
            stopRemote()
            useBluetooth(service, id)
        }
    }

    private val fallbackPolicy = FallbackPolicy()
    private var binding: BluetoothFallback? = null
    private var monitor: ScheduledFuture<*>? = null
    private val preferences by lazy { context.getSharedPreferences("bluetooth_remote", 0) }
    @Volatile private var foreground = true
    @Volatile private var choosing = false
    private fun now() = android.os.SystemClock.elapsedRealtime()
    private fun wifiEnabled() = runCatching {
        context.applicationContext.getSystemService(android.net.wifi.WifiManager::class.java)?.isWifiEnabled != false
    }.getOrDefault(true)

    // Only the serialized remote worker reads or changes this state.
    private var sleep: SleepSchedule? = null
    private var timerMessage = ""

    private fun timerState() = JSObject().apply {
        put("remaining", sleep?.deadline?.remaining(now()) ?: 0L)
        put("message", timerMessage)
        put("sessionId", connectionState.sessionId)
    }

    private fun stopSleep(message: String) {
        val timer = sleep ?: return
        sleep = null
        timerMessage = message
        timer.stop()
    }

    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun expireSleep(timer: SleepSchedule) {
        if (sleep !== timer) return
        val deadline = timer.deadline
        val time = now()
        if (time < deadline.due) return
        val current = connectionState.sessionId.takeIf { connectionState.state == "connected" }
        if (!deadline.maySend(current, time)) {
            stopSleep("Timer expired without sending sleep. Check the TV connection.")
            return
        }
        val ok = runCatching {
            val keyboard = bluetooth
            if (keyboard != null) keyboard.press(RemoteKey.SLEEP)
            else {
                val wifi = remote?.takeIf { it.id == deadline.session } ?: return@runCatching false
                wifi.session.sendNavigation(RemoteKey.SLEEP)
                true
            }
        }.getOrDefault(false)
        stopSleep(if (ok) "Sleep command sent." else "Could not send sleep. Check the TV connection.")
    }

    @PluginMethod
    fun sleepTimer(call: PluginCall) = resolveOnWorker(call, "Could not update the sleep timer.") {
        val session = connectionState.sessionId
        if (session == null || session != call.getString("sessionId") || connectionState.state != "connected")
            throw TvRemoteException("Reconnect to the TV first.", "DISCONNECTED")
        val minutes = call.getInt("minutes")
        if (minutes != null) {
            if (minutes !in 0..720) throw TvRemoteException("Choose 1 to 720 minutes.", "INVALID_TIME")
            stopSleep("")
            timerMessage = ""
            if (minutes > 0) {
                val timer = SleepSchedule(context.applicationContext, SleepDeadline.start(session, minutes, now()),
                    { worker.execute(it) }, ::expireSleep)
                sleep = timer
                try { timer.start() } catch (error: Exception) {
                    stopSleep("Timer could not start.")
                    throw error
                }
            }
        }
        timerState()
    }

    private val links by lazy { TvLinks(preferences) }

    @PluginMethod
    fun forgetTv(call: PluginCall) = runOnWorker(call, "Could not forget this TV.") {
        val id = call.getString("profileId") ?: throw TvRemoteException("Select a TV.", "NO_TV")
        if (connectionState.profileId == id || lifecycle.current?.host?.let { "wifi:$it" } == id)
            throw TvRemoteException("Disconnect this TV before removing it.", "ACTIVE_TV")
        links.migrate(call.getString("savedHost"))
        if (id.startsWith("wifi:")) tls.forget(id.removePrefix("wifi:"))
        links.forget(id)
    }

    private val volumeButtons = VolumeButtons()

    fun dispatchVolumeKey(event: android.view.KeyEvent): Boolean {
        if (!foreground) return false
        val state = connectionState
        val session = state.sessionId.takeIf { state.state == "connected" }
        return volumeButtons.dispatch(event.keyCode, event.action, event.repeatCount, event.eventTime, session) { id, key ->
            dispatchNativeKey(id, key, fromPhone = true)
        }
    }

    internal fun sendQuickKey(session: String, key: RemoteKey) =
        dispatchNativeKey(session, key, fromPhone = false)

    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun dispatchNativeKey(session: String, key: RemoteKey, fromPhone: Boolean) {
        try {
            worker.execute {
                if ((fromPhone && !foreground) || connectionState.state != "connected" ||
                    QuickKeys.resolve(connectionState.sessionId, session, key.name) == null) return@execute
                val keyboard = bluetooth
                if (keyboard != null) {
                    if (!runCatching { keyboard.press(key) }.getOrDefault(false)) bluetoothLost()
                    return@execute
                }
                val connected = remote?.takeIf { it.id == session } ?: return@execute
                try {
                    connected.session.sendNavigation(key)
                } catch (error: IOException) {
                    connectionLost(connected, error)
                }
            }
        } catch (_: RejectedExecutionException) {
            // The remote was closed while the key was in flight.
        }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        foreground = true
        onWorker { networkChanged(wifiEnabled()) }
    }

    override fun handleOnPause() {
        foreground = false
        volumeButtons.clear()
        onWorker { endSeek(); armFallback() }
        super.handleOnPause()
    }

    @PluginMethod
    fun setFallback(call: PluginCall) = runOnWorker(call, "Cannot change automatic fallback") {
        val enabled = call.getBoolean("enabled", true) == true
        links.migrate(call.getString("savedHost"))
        val id = connectionState.profileId ?: links.selected() ?: return@runOnWorker
        links.setAutomatic(id, enabled)
        if (connectionState.profileId == id) connectionState = connectionState.copy(automatic = enabled)
        if (!enabled && lifecycle.current?.let { "wifi:" + it.host } == id && switchCall == null) {
            fallbackPolicy.recovered()
            if (bluetooth == null) {
                releaseBluetooth()
            } else {
                // Keep the live Bluetooth session and stop the automatic return to Wi-Fi.
                stopMonitor()
                lifecycle.stop()
                reconnect?.cancel(false)
                reconnect = null
                attempt?.cancel()
                attempt = null
            }
        }
        armFallback()
    }

    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun releaseBluetooth() {
        if (bluetooth != null) endSeek()
        val service = bluetooth
        bluetooth = null
        service?.onLost = null
        if (binding != null) {
            binding?.close()
            binding = null
        } else service?.stopSelf()
    }

    private fun bluetoothLost() {
        stats.interrupted(now())
        releaseBluetooth()
        val id = links.selected()
        if (lifecycle.current != null) {
            fallbackPolicy.retry(now(), powerMode.btRetryMs)
            publishConnection("reconnecting", "Bluetooth disconnected. Retrying Wi-Fi and Bluetooth.")
            armFallback()
            if (attempt == null && switchCall == null) {
                reconnect?.cancel(false)
                connectToTv(lifecycle.current!!)
            }
        } else if (id != null && id.startsWith("wifi:") && links.automatic(id) && foreground) {
            startRemote(id.removePrefix("wifi:"))
        } else publishConnection("disconnected")
    }

    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun useBluetooth(service: KeyboardService, id: String) {
        if (lifecycle.current != null) {
            wifiReadyAfter = now() + powerMode.settleMs
            attempt?.cancel()
            attempt = null
            reconnect?.cancel(false)
            val request = lifecycle.current!!
            reconnect = worker.schedule({ connectToTv(request) }, powerMode.settleMs, TimeUnit.MILLISECONDS)
        }
        links.select(id)
        bluetooth = service
        service.onLost = {
            try {
                worker.execute { if (bluetooth === service) bluetoothLost() }
            } catch (_: RejectedExecutionException) {
                service.stopSelf()
            }
        }
        publishConnection("connected", sessionId = UUID.randomUUID().toString(), bluetoothName = service.deviceName)
        if (!service.connected) bluetoothLost()
    }

    private fun tick() {
        val request = lifecycle.current ?: return
        if (android.os.Build.VERSION.SDK_INT < 28 || !foreground || choosing) return
        val id = "wifi:" + request.host
        val enabled = links.automatic(id)
        val address = links.address(id) ?: return
        if (!enabled || binding != null || bluetooth != null) return
        if (remote != null || switchCall != null) return
        if (!fallbackPolicy.allowed(now(), request.host, id.removePrefix("wifi:"), foreground, enabled)) return
        if (android.os.Build.VERSION.SDK_INT >= 31 &&
            context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) return
        val adapter = context.getSystemService(android.bluetooth.BluetoothManager::class.java).adapter
        if (adapter?.isEnabled != true || adapter.bondedDevices.none { it.address == address }) return
        bindSavedTv(address, request, id)
    }

    // A cold Bluetooth start has no Wi-Fi lifecycle, retry loop, scan or pairing UI.
    @PluginMethod
    fun restoreBluetooth(call: PluginCall) = runOnWorker(
        call, "Could not restore Bluetooth. Check Bluetooth and retry.", returnConnection = true,
    ) {
        if (connectionState.state != "disconnected" || binding != null || choosing ||
            lifecycle.current != null || pairing != null) return@runOnWorker
        if (android.os.Build.VERSION.SDK_INT < 28) {
            throw TvRemoteException("Bluetooth remote requires Android 9 or later.", "UNSUPPORTED")
        }
        links.migrate(call.getString("savedHost"))
        val id = call.getString("profileId") ?: links.selected()
        val address = id?.let(links::address)
        if (address == null) {
            publishConnection("disconnected", "Select your Bluetooth TV again.", code = "BT_RESTORE")
            return@runOnWorker
        }
        if (android.os.Build.VERSION.SDK_INT >= 31 &&
            context.checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            publishConnection("disconnected", "Use Reconnect via Bluetooth to allow nearby devices.", code = "BT_RESTORE")
            return@runOnWorker
        }
        val adapter = context.getSystemService(android.bluetooth.BluetoothManager::class.java).adapter
        if (adapter?.isEnabled != true || adapter.bondedDevices.none { it.address == address }) {
            publishConnection("disconnected", "Check Bluetooth and the saved TV pairing, then reconnect.", code = "BT_RESTORE")
            return@runOnWorker
        }
        publishConnection("connecting", "Reconnecting via Bluetooth…", code = "BT_RESTORE")
        bindSavedTv(address, null, requireNotNull(id))
    }

    @androidx.annotation.RequiresApi(28)
    private fun bindSavedTv(address: String, request: RemoteConnectionLifecycle.Request?, id: String) {
        val attempt = BluetoothFallback(context.applicationContext, address) { source, result ->
            try {
                worker.execute {
                    if (binding !== source || lifecycle.current !== request || remote != null || choosing ||
                        !foreground || result == null || !result.connected) {
                        if (binding === source) {
                            binding = null
                            if (request == null) {
                                publishConnection("disconnected", "Bluetooth did not connect. Check the TV and retry.", code = "BT_RESTORE")
                            } else {
                                fallbackPolicy.retry(now(), powerMode.btRetryMs)
                                armFallback()
                            }
                        }
                        source.close()
                    } else useBluetooth(result, id)
                }
            } catch (_: RejectedExecutionException) {
                source.close()
            }
        }
        binding = attempt
        attempt.start()
    }

    private val stats = SessionStats()
    private var modeOverride: PowerMode? = null
    private val powerMode get() = modeOverride ?: PowerMode.parse(preferences.getString("power_mode", null))
    private var wifiEvents: android.net.ConnectivityManager.NetworkCallback? = null
    private var wifiReadyAfter = 0L

    private fun onWorker(action: () -> Unit) {
        try { worker.execute { action() } } catch (_: RejectedExecutionException) { /* Activity closed. */ }
    }

    private fun fallbackStatus(): String {
        val id = connectionState.profileId ?: lifecycle.current?.let { "wifi:${it.host}" } ?: links.selected()
            ?: return "No TV selected"
        if (!links.automatic(id)) return "Off"
        if (bluetooth != null) return if (id.startsWith("wifi:") && tls.hasSavedTv(id.removePrefix("wifi:")))
            "Wi-Fi saved" else "Bluetooth only"
        val saved = links.address(id) ?: return "No Bluetooth link"
        if (android.os.Build.VERSION.SDK_INT < 28) return "Unavailable"
        return try {
            val adapter = context.getSystemService(android.bluetooth.BluetoothManager::class.java)?.adapter
            when {
                adapter?.isEnabled != true -> "Bluetooth off"
                adapter.bondedDevices.none { it.address == saved } -> "Pair again"
                else -> "Bluetooth paired"
            }
        } catch (_: SecurityException) { "Permission needed" }
    }

    @PluginMethod
    fun diagnostics(call: PluginCall) = resolveOnWorker(call, "Could not check the connection.") {
        call.getString("mode")?.let { value ->
            val next = PowerMode.entries.firstOrNull { it.name == value }
                ?: throw TvRemoteException("Unknown power mode.", "INVALID_MODE")
            modeOverride = next
            preferences.edit().putString("power_mode", next.name).apply()
            armFallback()
        }
        val time = now()
        JSObject().apply {
            put("mode", powerMode.name)
            put("revision", connectionState.revision)
            put("fallback", fallbackStatus())
            put("retries", stats.attempts)
            stats.lastLoss(time)?.let { put("lastLoss", it) }
            if (connectionState.state == "connected") {
                stats.age(time)?.let { put("seconds", it) }
                stats.lastSendUs?.let { put("sendUs", it) }
            }
        }
    }

    private fun armFallback() {
        monitor?.cancel(false)
        monitor = null
        val request = lifecycle.current ?: return
        if (android.os.Build.VERSION.SDK_INT < 28 || !foreground || choosing || remote != null ||
            bluetooth != null || binding != null || switchCall != null) return
        val id = "wifi:" + request.host
        if (!links.automatic(id) || links.address(id) == null) return
        fallbackPolicy.unavailable(now(), wifiEnabled(), powerMode.graceMs)
        monitor = worker.schedule({
            monitor = null
            if (!lifecycle.isCurrent(request)) return@schedule
            try { tick() } catch (_: SecurityException) { /* Retry after permission changes. */ }
            if (binding == null && remote == null && bluetooth == null) {
                fallbackPolicy.retry(now(),powerMode.btRetryMs)
                armFallback()
            }
        }, fallbackPolicy.remaining(now()), TimeUnit.MILLISECONDS)
    }

    private fun networkChanged(available: Boolean) {
        val request = lifecycle.current ?: return
        if (switchCall != null || choosing) return
        if (!available && !wifiEnabled() && remote != null) {
            closeRemote()
            stats.interrupted(now())
            scheduleReconnect("Wi-Fi is off. Waiting for a connection.")
            return
        }
        if (remote != null || !foreground) return
        if (available && bluetooth != null) wifiReadyAfter = now() + powerMode.settleMs
        if (available && attempt == null && reconnect != null && connectionState.state != "connecting") {
            reconnect?.cancel(false)
            reconnect = worker.schedule({ connectToTv(request) }, 300, TimeUnit.MILLISECONDS)
        }
        armFallback()
    }

    private fun startMonitor() {
        if (wifiEvents == null) {
            val callback = object : android.net.ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: android.net.Network) = onWorker {
                    if (wifiEvents === this) networkChanged(true)
                }
                override fun onLost(network: android.net.Network) = onWorker {
                    if (wifiEvents === this) networkChanged(false)
                }
            }
            val filter = android.net.NetworkRequest.Builder()
                .addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI).build()
            runCatching {
                context.getSystemService(android.net.ConnectivityManager::class.java)!!
                    .registerNetworkCallback(filter, callback)
                wifiEvents = callback
            }
        }
        armFallback()
    }

    private fun stopMonitor() {
        monitor?.cancel(false)
        monitor = null
        val callback = wifiEvents ?: return
        wifiEvents = null
        runCatching { context.getSystemService(android.net.ConnectivityManager::class.java)?.unregisterNetworkCallback(callback) }
    }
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
        startRemote(host, savedWifiHost = call.getString("savedHost"))
    }

    // Keep the HID session live until the saved TV authenticates and activates its Wi-Fi controls.
    private var switchCall: PluginCall? = null
    private var resumeRetries = false

    @PluginMethod
    fun switchToWifi(call: PluginCall) = executeOnWorker(call) {
        val host = call.getString("host")?.trim()?.lowercase(Locale.ROOT)
        if (bluetooth == null || connectionState.sessionId != call.getString("sessionId") ||
            host.isNullOrEmpty() || switchCall != null) {
            call.reject("The connection changed. Check the active connection and retry.")
            return@executeOnWorker
        }
        if (!wifiEnabled()) {
            call.reject("Turn on Wi-Fi first. Bluetooth is still connected.")
            return@executeOnWorker
        }
        resumeRetries = lifecycle.current?.host == host
        switchCall = call
        reconnect?.cancel(false)
        reconnect = null
        attempt?.cancel()
        attempt = null
        val request = lifecycle.start(host, false)
        connectToTv(request)
    }

    private fun startRemote(host: String, afterPairing: Boolean = false, savedWifiHost: String? = null) {
        stopRemote()
        val request = lifecycle.start(host, afterPairing)
        links.migrate(savedWifiHost)
        startMonitor()
        publishConnection("connecting")
        reconnect = worker.schedule({ connectToTv(request) }, request.initialDelayMillis, TimeUnit.MILLISECONDS)
    }

    @PluginMethod
    fun getConnectionState(call: PluginCall) = resolveOnWorker(call, "Could not check TV state.") {
        connectionState.json().put("lastPress", stats.lastPress)
    }

    private fun connectToTv(request: RemoteConnectionLifecycle.Request) {
        if (!lifecycle.isCurrent(request) || attempt != null || remote != null) return
        reconnect = null
        if (bluetooth != null && switchCall == null) {
            val wait = wifiReadyAfter - now()
            if (wait > 0 || !wifiEnabled() || !foreground || sleep != null) {
                val delay = if (wait > 0) wait else powerMode.retryCap * 1000
                reconnect = worker.schedule({ connectToTv(request) }, delay, TimeUnit.MILLISECONDS)
                return
            }
        }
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
        val switching = switchCall
        switchCall = null
        val connection = result.getOrElse { exception ->
            if (switching != null) {
                switching.reject("Wi-Fi unavailable. Still on Bluetooth. Check the TV network or use Discover devices.")
                if (!resumeRetries && bluetooth != null) {
                    lifecycle.stop()
                    stopMonitor()
                    return
                }
            }
            handleRemoteFailure(request, exception)
            return
        }
        // The timer or foreground state may have changed during the TLS handshake.
        if (switching == null && bluetooth != null &&
            (sleep != null || !foreground || now() < wifiReadyAfter || !wifiEnabled())) {
            current.transport.close()
            connectToTv(request)
            return
        }
        if (switching != null && wifiEvents == null) startMonitor()
        fallbackPolicy.recovered()
        releaseBluetooth()
        links.select("wifi:" + request.host)
        remote = connection
        armFallback()
        reader.execute { readRemote(connection) }
        request.connected()
        publishConnection("connected", sessionId = connection.id)
        switching?.resolve(connectionState.json())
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
    fun launchYouTube(call: PluginCall) = runOnWorker(call, "Could not launch YouTube") {
        val connection = remote?.takeIf { it.id == call.getString("sessionId") }
            ?: throw TvRemoteException("YouTube requires a Wi-Fi connection to the TV.", "DISCONNECTED")
        try {
            connection.session.launchYouTube(call.getString("query"))
        } catch (error: TvRemoteException) {
            throw error
        } catch (error: IOException) {
            connectionLost(connection, error)
            throw error
        }
    }

    @PluginMethod
    fun pasteText(call: PluginCall) {
        discoveryHandler.post {
            if (!foreground || connectionState.state != "connected" ||
                connectionState.sessionId != call.getString("sessionId")) {
                call.reject("Open the keyboard on the connected TV.")
                return@post
            }
            try {
                val clip = context.getSystemService(android.content.ClipboardManager::class.java)?.primaryClip
                val text = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).text else null
                if (text != null && text.length > 512) call.reject("Use up to 512 characters.", "TOO_LONG")
                else call.resolve(JSObject().put("text", text?.toString().orEmpty()))
            } catch (_: SecurityException) {
                call.reject("Clipboard unavailable.")
            }
        }
    }

    @PluginMethod
    fun insertText(call: PluginCall) = runOnWorker(call, "Could not send text") {
        val connection = remote?.takeIf { it.id == call.getString("sessionId") && it.id == connectionState.sessionId }
            ?: throw TvRemoteException("TV session changed", "DISCONNECTED")
        try {
            connection.session.insertText(call.getString("text") ?: "")
        } catch (error: TvRemoteException) {
            throw error
        } catch (error: IOException) {
            connectionLost(connection, error)
            throw error
        }
    }

    @PluginMethod
    fun keyboardKey(call: PluginCall) = runOnWorker(call, "Could not type the key") {
        val c = when (val key = call.getString("key")) {
            "ENTER" -> '\n'
            "BACKSPACE" -> '\b'
            else -> key?.singleOrNull()?.takeIf { it in ' '..'~' }
                ?: throw TvRemoteException("Invalid character", "INVALID_KEY")
        }
        typeCharacter(call, c)
    }

    @PluginMethod
    fun typeSearchCharacter(call: PluginCall) = runOnWorker(call, "Could not type the search") {
        val c = call.getString("character")?.singleOrNull()
            ?.takeIf { it in 'a'..'z' || it in '0'..'9' || it == ' ' }
            ?: throw TvRemoteException("Invalid search character", "INVALID_KEY")
        typeCharacter(call, c)
    }

    private fun typeCharacter(call: PluginCall, c: Char) {
        val session = call.getString("sessionId")
        if (session == null || session != connectionState.sessionId)
            throw TvRemoteException("TV session changed", "DISCONNECTED")
        bluetooth?.let {
            if (!it.typeSearchCharacter(c)) {
                bluetoothLost()
                throw TvRemoteException("Bluetooth connection lost", "DISCONNECTED")
            }
            return
        }
        val connection = remote?.takeIf { it.id == session }
            ?: throw TvRemoteException("TV session changed", "DISCONNECTED")
        try {
            connection.session.typeSearchCharacter(c)
        } catch (error: TvRemoteException) {
            throw error
        } catch (error: IOException) {
            connectionLost(connection, error)
            throw error
        }
    }

    private var seekId: Int? = null
    private var seekForward = false
    private var seekDeadline: ScheduledFuture<*>? = null

    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    private fun endSeek() {
        if (seekId == null) return
        seekId = null
        seekDeadline?.cancel(false)
        seekDeadline = null
        // Release against the same transport before replacing or closing it.
        val keyboard = bluetooth
        val active = remote
        if (keyboard != null) {
            if (!runCatching { keyboard.seek(seekForward, false) }.getOrDefault(false))
                if (!worker.isShutdown) worker.execute { if (bluetooth === keyboard) bluetoothLost() }
        } else if (active != null) {
            try { active.session.seek(seekForward, false) }
            catch (error: Exception) { active.transport.close() }
        }
    }

    @PluginMethod
    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    fun seek(call: PluginCall) = runOnWorker(call, "Could not seek") {
        val id = call.getInt("id") ?: return@runOnWorker
        if (connectionState.sessionId != call.getString("sessionId")) return@runOnWorker
        if (call.getBoolean("pressed") != true) {
            if (id == seekId) endSeek()
            return@runOnWorker
        }
        if (!foreground || connectionState.state != "connected") return@runOnWorker
        endSeek()
        val forward = call.getBoolean("forward") == true
        val keyboard = bluetooth
        val active = remote
        if (keyboard != null) {
            if (!keyboard.seek(forward, true)) throw TvRemoteException("Bluetooth seek failed.", "SEEK_FAILED")
        } else if (active != null) {
            try { active.session.seek(forward, true) }
            catch (error: Exception) {
                connectionLost(active, error)
                throw error
            }
        } else return@runOnWorker
        seekId = id
        seekForward = forward
        seekDeadline = worker.schedule({ endSeek() }, 30, TimeUnit.SECONDS)
    }

    @PluginMethod
    // Only API 28+ can enter Bluetooth setup or obtain a live HID service.
    @android.annotation.SuppressLint("NewApi")
    fun sendKey(call: PluginCall) = runOnWorker(call, "The key could not be sent") {
        val session = call.getString("sessionId")
        if (session == null || session != connectionState.sessionId || connectionState.state != "connected")
            throw TvRemoteException("TV session changed", "DISCONNECTED")
        val key = RemoteKey.entries.firstOrNull { it.name == call.getString("key") }
            ?: throw TvRemoteException("Unknown remote key", "INVALID_KEY")
        val pressId = call.getInt("pressId")?.takeIf { it > 0 }
            ?: throw TvRemoteException("Invalid key press", "INVALID_KEY")
        if (!stats.accept(pressId)) return@runOnWorker
        val started = System.nanoTime()
        val keyboard = bluetooth
        if (keyboard != null) {
            if (!keyboard.press(key)) {
                bluetoothLost()
                throw TvRemoteException("Bluetooth connection lost", "DISCONNECTED")
            }
        } else {
            val connection = remote?.takeIf { it.id == session }
                ?: throw TvRemoteException("The TV connection is unavailable", "DISCONNECTED")
            try { connection.session.sendKey(key, pressId) }
            catch (exception: Exception) {
                connectionLost(connection, exception)
                throw exception
            }
        }
        stats.sent(System.nanoTime() - started)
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
            stopSleep("")
            clearPairing()
            stopRemote()
            RemoteWidget.update(context.applicationContext, this, null)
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
        stats.interrupted(now())
        closeRemote()
        if (tvRejectedClientCertificate(exception)) {
            connectionFailed("TV rejected the saved pairing. Pair the TV again.", "PAIRING_REJECTED")
        } else {
            scheduleReconnect(connectionErrorMessage(exception))
        }
    }

    private fun scheduleReconnect(message: String) {
        val request = lifecycle.current ?: return
        stats.retry()
        val mode = powerMode
        val delay = mode.retrySeconds(request.nextRetryDelaySeconds(mode.retryCap), foreground, bluetooth != null)
        armFallback()
        if (bluetooth == null) publishConnection("reconnecting", message)
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Retrying remote connection in ${delay}s")
        reconnect = worker.schedule({ connectToTv(request) }, delay, TimeUnit.SECONDS)
    }

    private fun connectionFailed(message: String?, code: String? = null) {
        val host = lifecycle.current?.host
        if (bluetooth != null) {
            lifecycle.stop()
            stopMonitor()
            return
        }
        stopRemote()
        publishConnection("disconnected", message, host = host, code = code)
    }

    private fun publishConnection(
        state: String, message: String? = null, sessionId: String? = null,
        host: String? = lifecycle.current?.host, code: String? = null, bluetoothName: String? = null,
    ) {
        if (state == "connected") stats.connected(now())
        val profile = if (state == "connected") links.selected() else null
        val next = ConnectionState(state, connectionState.revision + 1, message, sessionId, host, code, bluetoothName,
            profile, profile?.let(links::automatic))
        if (sleep != null && (state != "connected" || sleep?.deadline?.session != sessionId))
            stopSleep("Sleep timer cancelled because the TV connection changed.")
        val updateWidget = connectionState.revision == 0L || connectionState.sessionId != next.sessionId
        connectionState = next
        if (updateWidget) RemoteWidget.update(context.applicationContext, this, next.sessionId)
        if (BuildConfig.DEBUG) Log.i(REMOTE_LOG_TAG, "Remote state=$state revision=${next.revision}")
        notifyListeners("connectionChanged", next.json())
    }

    private fun stopRemote() {
        switchCall?.reject("Wi-Fi switch cancelled.")
        switchCall = null
        stopMonitor()
        fallbackPolicy.recovered()
        releaseBluetooth()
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
        if (remote != null) endSeek()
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
        val host: String? = null, val code: String? = null, val bluetoothName: String? = null,
        val profileId: String? = null, val automatic: Boolean? = null,
    ) {
        fun json() = JSObject().apply {
            profileId?.let { put("profileId", it) }
            automatic?.let { put("automatic", it) }
            bluetoothName?.let { put("bluetoothName", it) }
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

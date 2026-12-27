package com.miremote.app

import android.app.*
import android.bluetooth.*
import android.content.Intent
import android.os.Binder
import androidx.annotation.RequiresApi

@RequiresApi(28)
class KeyboardService : Service(), BluetoothProfile.ServiceListener {
    inner class LocalBinder : Binder() { val service get() = this@KeyboardService }
    override fun onBind(intent: Intent) = LocalBinder()
    private val timeout = android.os.Handler(android.os.Looper.getMainLooper())
    private val adapter by lazy { getSystemService(BluetoothManager::class.java).adapter }
    @Volatile private var hid: BluetoothHidDevice? = null
    @Volatile private var target: BluetoothDevice? = null
    @Volatile private var closed = false
    @Volatile var onLost: (() -> Unit)? = null
    val deviceAddress get() = guarded<String?>(null) { target?.address }
    // guarded() handles Bluetooth permission loss during the platform call.
    @get:android.annotation.SuppressLint("MissingPermission")
    val deviceName get() = guarded("Android TV") { target?.name ?: "Android TV" }
    var update: (() -> Unit)? = null
    var status = "Starting Bluetooth…"
        private set
    var ready = false
        private set
    val connected get() = target != null
    private var requested: BluetoothDevice? = null
    var connectionFailed = false
        private set
    fun connectedTo(device: BluetoothDevice) = target == device
    val devices get() = adapter?.bondedDevices.orEmpty().filter { it.type != BluetoothDevice.DEVICE_TYPE_LE }

    private inline fun <T> guarded(fallback: T, operation: () -> T): T {
        return try { operation() } catch (_: SecurityException) {
            ready = false
            target = null
            connectionFailed = true
            if (!closed) timeout.post { if (!closed) show("Allow Nearby devices to reconnect Bluetooth.") }
            fallback
        }
    }

    private fun show(message: String) {
        status = message
        if (!connected || !ready) onLost?.invoke()
        update?.invoke()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("keyboard", "Bluetooth remote", NotificationManager.IMPORTANCE_LOW))
        if (!guarded(false) {
            startForeground(11, Notification.Builder(this, "keyboard")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Hero Remote · Bluetooth")
            .setContentText("Use Settings → Disconnect to end this session.")
                .build())
            true
        }) {
            stopSelf()
            return
        }
        if (!guarded(false) { adapter?.getProfileProxy(this, this, BluetoothProfile.HID_DEVICE) == true })
            show("Bluetooth keyboard mode is unavailable on this phone.")
        timeout.postDelayed({
            if (!closed && !ready) show("Keyboard mode did not start. Check phone support and reopen the remote.")
        }, 12000)
    }

    // HID registration follows the Nearby devices check in the activity or saved-TV entry point.
    private val callback = object : BluetoothHidDevice.Callback() {
        @android.annotation.SuppressLint("MissingPermission")
        override fun onAppStatusChanged(device: BluetoothDevice?, registered: Boolean) {
            if (closed) return
            timeout.removeCallbacksAndMessages(null)
            ready = registered
            target = null
            if (registered && device != null && hid?.getConnectionState(device) == BluetoothProfile.STATE_CONNECTED)
                onConnectionStateChanged(device, BluetoothProfile.STATE_CONNECTED)
            else show(if (registered) "Select a paired TV or pair a new one." else "Session ended. Close and reopen Bluetooth remote.")
        }

        @android.annotation.SuppressLint("MissingPermission")
        override fun onConnectionStateChanged(device: BluetoothDevice, state: Int) {
            if (closed || !ready) return
            if (requested != null && device != requested) return
            if (target != null && device != target) return
            connectionFailed = device == requested && state == BluetoothProfile.STATE_DISCONNECTED
            target = device.takeIf { state == BluetoothProfile.STATE_CONNECTED }
            val name = device.name ?: device.address
            show(when (state) {
                BluetoothProfile.STATE_CONNECTED -> "Connected · $name"
                BluetoothProfile.STATE_CONNECTING -> "Connecting to $name…"
                else -> "Disconnected · $name. Select the TV to reconnect."
            })
        }

        @android.annotation.SuppressLint("MissingPermission")
        override fun onGetReport(device: BluetoothDevice, type: Byte, id: Byte, bufferSize: Int) {
            if (!closed && type == BluetoothHidDevice.REPORT_TYPE_INPUT && id.toInt() in 1..2)
                hid?.replyReport(device, type, id, ByteArray(if (id.toInt() == 1) 8 else 2))
        }
    }

    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
        if (closed) {
            runCatching { adapter?.closeProfileProxy(profile, proxy) }
            return
        }
        hid = proxy as BluetoothHidDevice
        // Report 1 is a keyboard. Report 2 is one 16-bit consumer usage.
        val descriptor = "05 01 09 06 A1 01 85 01 05 07 19 E0 29 E7 15 00 25 01 75 01 95 08 81 02 " +
            "95 01 75 08 81 01 95 05 75 01 05 08 19 01 29 05 91 02 95 01 75 03 91 01 " +
            "95 06 75 08 15 00 25 65 05 07 19 00 29 65 81 00 C0 " +
            "05 0C 09 01 A1 01 85 02 15 00 26 FF 03 19 00 2A FF 03 75 10 95 01 81 00 C0"
        val settings = BluetoothHidDeviceAppSdpSettings("Hero Remote", "TV keyboard", "Hero Remote",
            BluetoothHidDevice.SUBCLASS1_KEYBOARD, descriptor.split(" ").map { it.toInt(16).toByte() }.toByteArray())
        if (!guarded(false) { proxy.registerApp(settings, null, null, mainExecutor, callback) })
            show("Cannot register keyboard. Close any other Bluetooth keyboard app and retry.")
    }

    override fun onServiceDisconnected(profile: Int) {
        ready = false
        target = null
        show("Bluetooth unavailable. Check Bluetooth and reopen the remote.")
    }

    // The original previews requested HID directly for a previously bonded TV.
    // Only a connection callback for the requested host completes the handoff.
    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    fun connectSaved(device: BluetoothDevice): Boolean {
        if (!ready || closed) return false
        if (connectedTo(device)) return true
        if (connected) return false
        connectionFailed = false
        requested = device
        return guarded(false) { hid?.connect(device) == true }
    }

    // HID registration follows the Nearby devices check in the activity or saved-TV entry point.
    @android.annotation.SuppressLint("MissingPermission")
    fun connect(device: BluetoothDevice): Boolean {
        if (!ready) return false
        connectionFailed = false
        requested = device
        if (connectedTo(device)) return true
        target?.let { hid?.disconnect(it) }
        target = null
        return when (hid?.getConnectionState(device)) {
            BluetoothProfile.STATE_CONNECTED -> {
                target = device
                true
            }
            BluetoothProfile.STATE_CONNECTING -> true
            else -> hid?.connect(device) == true
        }
    }

    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    fun cancelConnection(device: BluetoothDevice) {
        if (requested != device) return
        requested = null
        connectionFailed = false
        guarded(false) { hid?.disconnect(device) == true }
    }

    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    internal fun seek(forward: Boolean, pressed: Boolean): Boolean {
        val device = target ?: return false
        return !closed && guarded(false) { hid?.sendReport(device, 2, seekReport(forward, pressed)) == true }
    }

    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    internal fun typeSearchCharacter(c: Char): Boolean {
        val device = target ?: return false
        val keyboard = hid ?: return false
        return !closed && guarded(false) { sendCharacter(c) { bytes -> keyboard.sendReport(device, 1, bytes) } }
    }

    // guarded() handles Bluetooth permission loss during the platform call.
    @android.annotation.SuppressLint("MissingPermission")
    internal fun press(key: com.miremote.app.remote.RemoteKey): Boolean {
        val device = target ?: return false
        val keyboard = hid ?: return false
        return !closed && guarded(false) { sendTap(key) { id, bytes -> keyboard.sendReport(device, id, bytes) } }
    }

    override fun onDestroy() {
        onLost?.invoke()
        onLost = null
        closed = true
        timeout.removeCallbacksAndMessages(null)
        update = null
        hid?.let { keyboard ->
            runCatching { target?.let { keyboard.disconnect(it) } }
            runCatching { keyboard.unregisterApp() }
            runCatching { adapter?.closeProfileProxy(BluetoothProfile.HID_DEVICE, keyboard) }
        }
        super.onDestroy()
    }
}

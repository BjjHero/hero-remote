package com.miremote.app

import android.Manifest.permission.*
import android.app.Activity
import android.bluetooth.*
import android.content.*
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.*
import android.view.*
import android.widget.*
import androidx.annotation.RequiresApi

@RequiresApi(28)
class KeyboardActivity : Activity(), ServiceConnection {
    private lateinit var panel: LinearLayout
    private var keyboard: KeyboardService? = null
    private var bound = false
    private var handedOff = false
    private val saved by lazy { getSharedPreferences("bluetooth_remote", MODE_PRIVATE) }
    private val controls by lazy { intent.extras?.getBinder("navigation") as? PairingControls }
    private var direct = false
    private var attempted = false
    private val permissions get() = when {
        Build.VERSION.SDK_INT >= 31 && direct -> arrayOf(BLUETOOTH_CONNECT)
        Build.VERSION.SDK_INT >= 31 -> arrayOf(BLUETOOTH_CONNECT, BLUETOOTH_SCAN)
        direct -> emptyArray<String>()
        else -> arrayOf(ACCESS_FINE_LOCATION)
    }
    private val adapter by lazy { getSystemService(BluetoothManager::class.java).adapter }
    private val results = BluetoothDiscovery<BluetoothDevice>()
    private val handler = Handler(Looper.getMainLooper())
    private var scanned = false
    private var scanning = false
    private val selected get() = results.selected
    private var connecting = false
    private var message = ""
    private val scanDeadline = Runnable {
        stopScan()
        render()
    }
    private val connectionDeadline = Runnable {
        failed("Connection timed out. Check your TV’s Bluetooth settings and retry.")
    }

    private fun permitted() = permissions.all { checkSelfPermission(it) == PERMISSION_GRANTED }

    private val receiver = object : BroadcastReceiver() {
        @Suppress("DEPRECATION")
        // permitted() gates discovery, selection and bond callbacks for this Android version.
        @android.annotation.SuppressLint("MissingPermission")
        override fun onReceive(context: Context, intent: Intent) {
            if (isFinishing || handedOff || !permitted()) return
            val device = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE)
            when (intent.action) {
                BluetoothDevice.ACTION_FOUND -> {
                    if (!scanning || device == null || device.type == BluetoothDevice.DEVICE_TYPE_LE) return
                    results.add(device)
                }
                BluetoothAdapter.ACTION_DISCOVERY_FINISHED -> {
                    if (!scanning || adapter?.isDiscovering == true) return
                    scanning = false
                    handler.removeCallbacks(scanDeadline)
                }
                BluetoothDevice.ACTION_BOND_STATE_CHANGED -> {
                    if (device == null || device != selected) return
                    when (device.bondState) {
                        BluetoothDevice.BOND_BONDED -> return connectPaired(device, newlyPaired = true)
                        BluetoothDevice.BOND_NONE -> return failed("Pairing was cancelled or declined. Select the TV to retry.")
                    }
                }
                BluetoothAdapter.ACTION_STATE_CHANGED -> {
                    if (adapter?.isEnabled != true) stopScan()
                }
            }
            render()
        }
    }

    private fun stopScan() {
        handler.removeCallbacks(scanDeadline)
        if (!scanning) return
        scanning = false
        if (permitted()) runCatching { adapter?.cancelDiscovery() }
    }

    private fun scan() {
        scanned = true
        results.reset()
        message = ""
        if (Build.VERSION.SDK_INT < 31 && !getSystemService(android.location.LocationManager::class.java).isLocationEnabled) {
            message = "Turn on Location in Android settings for Bluetooth discovery, then scan again."
            return
        }
        scanning = runCatching { adapter?.startDiscovery() == true }.getOrDefault(false)
        if (scanning) handler.postDelayed(scanDeadline, 20000)
        else message = "Could not start Bluetooth discovery. Check Bluetooth and scan again."
    }

    private fun failed(reason: String) {
        handler.removeCallbacks(connectionDeadline)
        if (isFinishing || handedOff) return
        setResult(RESULT_CANCELED, Intent().putExtra("connectionError", reason))
        finish()
        selected?.let { keyboard?.cancelConnection(it) }
        results.retry()
        connecting = false
    }

    // permitted() gates discovery, selection and bond callbacks for this Android version.
    @android.annotation.SuppressLint("MissingPermission")
    private fun select(device: BluetoothDevice) {
        if (!permitted() || !results.select(device)) return
        stopScan()
        (panel.parent as? ScrollView)?.scrollTo(0, 0)
        if (device.bondState == BluetoothDevice.BOND_BONDED) return connectPaired(device)
        message = "Pairing with ${device.name ?: device.address}… Confirm any matching code on the phone and TV."
        handler.postDelayed(connectionDeadline, 90000)
        if (device.bondState != BluetoothDevice.BOND_BONDING && !device.createBond())
            return failed("Could not start pairing. Check that the TV accepts pairing requests.")
        render()
    }

    // permitted() gates discovery, selection and bond callbacks for this Android version.
    @android.annotation.SuppressLint("MissingPermission")
    private fun connectPaired(device: BluetoothDevice, newlyPaired: Boolean = false) {
        if (connecting || selected != device) return
        connecting = true
        message = "Connecting to ${device.name ?: device.address}…"
        handler.removeCallbacks(connectionDeadline)
        handler.postDelayed(connectionDeadline, 20000)
        val accepted = if (newlyPaired) keyboard?.connect(device) else keyboard?.connectSaved(device)
        if (accepted != true)
            return failed(if (newlyPaired) "Could not connect. The TV must accept Bluetooth keyboards."
                else "Android could not start the Bluetooth connection. Check that the TV is awake and retry.")
        render()
    }

    private val serviceIntent get() = Intent(this, KeyboardService::class.java)

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        direct = intent.getBooleanExtra("reconnect", false)
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_FOUND)
            addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED)
            addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED)
            addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
        }
        androidx.core.content.ContextCompat.registerReceiver(this, receiver, filter,
            androidx.core.content.ContextCompat.RECEIVER_EXPORTED)
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            val gap = dp(12)
            setPadding(gap, gap, gap, gap)
        }
        setContentView(ScrollView(this).apply {
            setBackgroundColor(Color.rgb(16, 17, 20))
            setOnApplyWindowInsetsListener { view, insets ->
                view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                insets
            }
            addView(panel)
        })
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun label(value: String, size: Float = 16f) {
        panel.addView(TextView(this).apply {
            text = value
            textSize = size
            setTextColor(if (size >= 20f) Color.WHITE else Color.rgb(177, 180, 189))
            if (size >= 20f) setTypeface(typeface, android.graphics.Typeface.BOLD)
            gravity = Gravity.START
            setPadding(0, dp(10), 0, dp(10))
        })
    }

    private fun button(title: String, action: () -> Unit) = Button(this).apply {
        text = title
        isAllCaps = false
        setTextColor(Color.WHITE)
        backgroundTintList = null
        val shape = GradientDrawable().apply {
            cornerRadius = dp(15).toFloat()
            setStroke(dp(1), Color.rgb(56, 58, 66))
            setColor(if (title == "Back") Color.TRANSPARENT else Color.rgb(37, 39, 45))
        }
        background = android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x33ff8a3d), shape, null)
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) }
        minHeight = dp(48)
        textSize = 16f
        setOnClickListener { action() }
    }

    private fun wifiControls() {
        val remote = controls ?: return
        if (!remote.available()) {
            if (selected != null) label("Wi-Fi remote unavailable. TV confirmation requires an existing control connection.", 14f)
            return
        }
        val hint = TextView(this).apply {
            text = "Wi-Fi remote · Check the code before choosing Pair on your TV."
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(0, 12, 0, 12)
        }
        panel.addView(hint)
        val keys = listOf("UP", "LEFT", "OK", "RIGHT", "DOWN", "BACK")
        val names = listOf("Up", "Left", "OK", "Right", "Down", "Back")
        for (row in listOf(listOf(0, 4, 5), listOf(1, 2, 3))) {
            panel.addView(LinearLayout(this).apply {
                row.forEach { index ->
                    addView(button(names[index]) {
                        remote.press(com.miremote.app.remote.RemoteKey.valueOf(keys[index])) { sent ->
                            if (!sent) hint.text = "Wi-Fi remote disconnected. Check your connection."
                        }
                    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                }
            })
        }
    }

    // permitted() gates discovery, selection and bond callbacks for this Android version.
    @android.annotation.SuppressLint("MissingPermission")
    private fun render() {
        if (isFinishing || handedOff) return
        panel.removeAllViews()
        label(if (direct) "Reconnect via Bluetooth" else "Discover devices", 24f)
        panel.addView(button(if (selected == null) "Back" else "Cancel") { finish() })
        wifiControls()
        val adapter = this.adapter
        if (adapter == null) return label("This phone has no Bluetooth adapter.")
        if (!permitted()) {
            val modern = Build.VERSION.SDK_INT >= 31
            label(if (modern) "Allow nearby devices to find and connect to your TV."
                else "Android requires location permission to scan for Bluetooth devices.")
            panel.addView(button(if (modern) "Allow nearby devices" else "Allow location") { requestPermissions(permissions, 1) })
            return
        }
        if (!adapter.isEnabled) {
            panel.addView(button("Enable Bluetooth") { startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) })
            return
        }
        if (!bound) {
            startForegroundService(serviceIntent)
            bound = bindService(serviceIntent, this, BIND_AUTO_CREATE)
        }
        val session = keyboard ?: return label("Opening Bluetooth…")
        if (!session.ready) return label(session.status)
        val choice = selected
        if (choice != null) {
            if (results.canUse(choice, choice.bondState == BluetoothDevice.BOND_BONDED, session.connectedTo(choice))) {
                if (handedOff || isFinishing) return
                handedOff = true
                handler.removeCallbacks(connectionDeadline)
                session.update = null
                setResult(RESULT_OK, Intent().putExtras(Bundle().apply {
                    putBinder("session", session.LocalBinder())
                }))
                finish()
                return
            }
            if (connecting && session.connectionFailed) return failed(session.status)
            return label(message)
        }

        if (direct) {
            if (!attempted) {
                attempted = true
                val device = results.selectSaved(saved.getString("last_tv", null), session.devices) { it.address }
                if (device != null && device.bondState == BluetoothDevice.BOND_BONDED)
                    return connectPaired(device)
                results.retry()
                return failed("Saved pairing unavailable. Choose your TV from paired devices or pair it again.")
            }
            label(message)
            panel.addView(button("Retry Bluetooth") { attempted = false; render() })
            panel.addView(button("Choose a TV") { direct = false; render() })
            return
        }
        if (!scanned && !isFinishing) scan()
        val paired = session.devices
        val nearby = results.nearby(paired)
        label(when {
            scanning -> "Looking for nearby Bluetooth devices…"
            message.isNotEmpty() -> message
            nearby.isEmpty() -> "No new devices found. Make sure your TV is discoverable, then scan again."
            else -> "Select your TV to pair."
        })
        fun listDevices(title: String, devices: List<BluetoothDevice>) {
            if (devices.isEmpty()) return
            label(title, 16f)
            for (device in devices) {
                val name = device.name?.takeIf { it.isNotBlank() } ?: "Unknown device"
                panel.addView(button("$name · ${device.address.takeLast(5)}") { select(device) })
            }
        }
        listDevices("Paired", paired)
        listDevices("Nearby", nearby)
        panel.addView(button(if (scanning) "Cancel scan" else "Scan again") {
            if (scanning) {
                stopScan()
                message = "Scan cancelled."
            } else scan()
            render()
        })
    }

    override fun onStop() {
        stopScan()
        super.onStop()
    }

    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
        keyboard = (binder as KeyboardService.LocalBinder).service
        keyboard?.update = ::render
        render()
    }

    override fun onServiceDisconnected(name: ComponentName) {
        keyboard = null
        failed("Bluetooth stopped. Check Bluetooth and reconnect.")
    }

    override fun onDestroy() {
        unregisterReceiver(receiver)
        stopScan()
        handler.removeCallbacksAndMessages(null)
        keyboard?.update = null
        if (bound) {
            unbindService(this)
            if (!handedOff) stopService(serviceIntent)
        }
        super.onDestroy()
    }
}

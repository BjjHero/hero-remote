package com.miremote.app

import android.bluetooth.BluetoothDevice
import android.content.*
import android.os.*
import androidx.annotation.RequiresApi
import java.io.Closeable

// One foreground, bound-only attempt. Only the main thread touches service callbacks.
// The binding owns the HID service until Wi-Fi is authenticated again or the user stops.
@RequiresApi(28)
internal class BluetoothFallback(
    private val context: Context,
    private val address: String,
    private val result: (BluetoothFallback, KeyboardService?) -> Unit,
) : ServiceConnection, Closeable {
    private val main = Handler(Looper.getMainLooper())
    private var bound = false
    private var closed = false
    private var service: KeyboardService? = null
    private var requested = false
    private var delivered = false
    private val deadline = Runnable { finish(null) }

    fun start() {
        main.post {
            if (closed) return@post
            bound = runCatching {
                context.bindService(Intent(context, KeyboardService::class.java), this, Context.BIND_AUTO_CREATE)
            }.getOrDefault(false)
            if (!bound) finish(null) else main.postDelayed(deadline, 15000)
        }
    }

    override fun onServiceConnected(name: ComponentName, binder: IBinder) {
        if (closed) return
        val keyboard = (binder as KeyboardService.LocalBinder).service
        service = keyboard
        keyboard.update = { checkConnection(keyboard) }
        checkConnection(keyboard)
    }

    private fun checkConnection(keyboard: KeyboardService) {
        if (closed || delivered || !keyboard.ready) return
        try {
            val tv = keyboard.devices.singleOrNull { it.address == address && it.bondState == BluetoothDevice.BOND_BONDED }
                ?: return finish(null)
            if (!requested) {
                requested = true
                if (!keyboard.connectSaved(tv)) return finish(null)
            }
            if (keyboard.connectionFailed) finish(null)
            else if (keyboard.connectedTo(tv)) finish(keyboard)
        } catch (_: SecurityException) {
            finish(null)
        }
    }

    private fun finish(connected: KeyboardService?) {
        if (closed || delivered) return
        delivered = true
        main.removeCallbacks(deadline)
        service?.update = null
        result(this, connected)
    }

    override fun onServiceDisconnected(name: ComponentName) {
        if (delivered) service?.onLost?.invoke() else finish(null)
    }

    override fun close() {
        main.post {
            if (!closed) {
                closed = true
                main.removeCallbacks(deadline)
                service?.update = null
                if (bound) context.unbindService(this)
            }
        }
    }
}

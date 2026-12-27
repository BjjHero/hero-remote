package com.miremote.app.remote

import android.view.KeyEvent

/** One physical press belongs to the session that received its first down event. */
internal class VolumeButtons {
    private data class Hold(val session: String, var lastSent: Long)
    private val held = mutableMapOf<Int, Hold>()

    fun clear() = held.clear()

    fun dispatch(code: Int, action: Int, repeat: Int, time: Long, session: String?,
                 send: (String, RemoteKey) -> Unit): Boolean {
        val key = when (code) {
            KeyEvent.KEYCODE_VOLUME_UP -> RemoteKey.VOLUME_UP
            KeyEvent.KEYCODE_VOLUME_DOWN -> RemoteKey.VOLUME_DOWN
            else -> return false
        }
        if (action == KeyEvent.ACTION_UP) return held.remove(code) != null
        if (action != KeyEvent.ACTION_DOWN) return false
        if (repeat == 0) {
            held.remove(code)
            if (session == null) return false
            held[code] = Hold(session, time)
            send(session, key)
        } else {
            val press = held[code] ?: return false
            if (press.session == session && time - press.lastSent >= 120L) {
                press.lastSent = time
                send(session, key)
            }
        }
        return true
    }
}

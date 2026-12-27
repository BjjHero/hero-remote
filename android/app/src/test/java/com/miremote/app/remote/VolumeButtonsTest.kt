package com.miremote.app.remote

import android.view.KeyEvent.*
import org.junit.Assert.*
import org.junit.Test

class VolumeButtonsTest {
    private val buttons = VolumeButtons()
    private val sent = mutableListOf<Pair<String, RemoteKey>>()
    private fun press(code: Int, session: String?, time: Long = 0, repeat: Int = 0, action: Int = ACTION_DOWN) =
        buttons.dispatch(code, action, repeat, time, session) { id, key -> sent.add(id to key) }

    @Test fun tapsGoOnceToTheActiveSession() {
        for (session in listOf("wifi", "bluetooth")) {
            for (code in listOf(KEYCODE_VOLUME_UP, KEYCODE_VOLUME_DOWN)) {
                assertTrue(press(code, session))
                assertTrue(press(code, session, action = ACTION_UP))
            }
        }
        assertEquals(listOf("wifi" to RemoteKey.VOLUME_UP, "wifi" to RemoteKey.VOLUME_DOWN,
            "bluetooth" to RemoteKey.VOLUME_UP, "bluetooth" to RemoteKey.VOLUME_DOWN), sent)
    }

    @Test fun phoneKeepsDisconnectedPressAndUnrelatedKeys() {
        assertFalse(press(KEYCODE_VOLUME_UP, null))
        assertFalse(press(KEYCODE_VOLUME_UP, "wifi", 500, 1))
        assertFalse(press(KEYCODE_VOLUME_UP, "wifi", action = ACTION_UP))
        assertFalse(press(KEYCODE_BACK, "wifi"))
        assertFalse(press(KEYCODE_VOLUME_MUTE, "wifi"))
        assertTrue(sent.isEmpty())
    }

    @Test fun holdIsPacedAndCannotCrossSessions() {
        assertTrue(press(KEYCODE_VOLUME_DOWN, "wifi"))
        assertTrue(press(KEYCODE_VOLUME_DOWN, "wifi", 500, 1))
        assertTrue(press(KEYCODE_VOLUME_DOWN, "wifi", 550, 2))
        assertTrue(press(KEYCODE_VOLUME_DOWN, "wifi", 620, 3))
        assertTrue(press(KEYCODE_VOLUME_DOWN, null, 800, 4))
        assertTrue(press(KEYCODE_VOLUME_DOWN, "bt", 990, 5))
        assertTrue(press(KEYCODE_VOLUME_DOWN, "bt", action = ACTION_UP))
        assertEquals(List(3) { "wifi" to RemoteKey.VOLUME_DOWN }, sent)
    }

    @Test fun pauseReleasesAllKeys() {
        press(KEYCODE_VOLUME_UP, "bt")
        buttons.clear()
        assertFalse(press(KEYCODE_VOLUME_UP, "bt", 500, 1))
        assertEquals(1, sent.size)
    }
}

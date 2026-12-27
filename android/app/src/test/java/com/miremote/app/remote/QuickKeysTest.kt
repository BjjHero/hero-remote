package com.miremote.app.remote

import org.junit.Assert.*
import org.junit.Test

class QuickKeysTest {
    @Test fun homeWidgetHasOnlyItsNineIntendedKeys() {
        val expected = listOf(RemoteKey.VOLUME_DOWN, RemoteKey.PLAY_PAUSE, RemoteKey.VOLUME_UP, RemoteKey.MUTE,
            RemoteKey.UP, RemoteKey.DOWN, RemoteKey.LEFT, RemoteKey.RIGHT, RemoteKey.OK)
        assertEquals(expected, QuickKeys.allowed)
        for (key in RemoteKey.entries)
            assertEquals(key.takeIf { it in expected }, QuickKeys.resolve("tv", "tv", key.name))
    }

    @Test fun staleMissingAndMalformedActionsFailClosed() {
        assertNull(QuickKeys.resolve("new", "old", "MUTE"))
        assertNull(QuickKeys.resolve(null, null, "MUTE"))
        assertNull(QuickKeys.resolve("new", "new", null))
        assertNull(QuickKeys.resolve("new", "new", "UNKNOWN"))
    }
}

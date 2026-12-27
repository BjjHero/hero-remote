package com.miremote.app.remote

import org.junit.Assert.*
import org.junit.Test

class TvLinksTest {
    @Test fun knownBluetoothTvsCannotBeReassignedByChoosingAnotherWifiHost() {
        assertEquals("wifi:room1", chooseProfile("wifi:room1", "room2"))
        assertEquals("bt:main", chooseProfile("bt:main", "room2"))
        assertEquals("wifi:room2", chooseProfile(null, "room2"))
        assertTrue(chooseProfile(null, "room2", occupied = true).startsWith("bt:"))
    }
    @Test fun standaloneDevicesDoNotDependOnTheirDisplayName() {
        val id = chooseProfile(null, null)
        assertTrue(id.startsWith("bt:"))
        assertNotEquals(id, chooseProfile(null, null))
        assertEquals(id, chooseProfile(id, null))
    }
}

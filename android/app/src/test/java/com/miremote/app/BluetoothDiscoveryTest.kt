package com.miremote.app

import org.junit.Assert.*
import org.junit.Test

class BluetoothDiscoveryTest {
    @Test fun directReconnectRequiresCurrentBondAndExactAddress() {
        val scan = BluetoothDiscovery<String>()
        scan.add("old")
        assertNull(scan.selectSaved("old", listOf("other")) { it })
        assertNull(scan.selectSaved(null, listOf("other")) { it })
        assertNull(scan.selected)
        assertEquals("saved", scan.selectSaved("saved", listOf("other", "saved")) { it })
        assertNull(scan.selectSaved("other", listOf("other")) { it })
        assertTrue(scan.canUse("saved", true, true))
    }

    @Test fun removesDuplicatesAndAlreadyPairedResults() {
        val scan = BluetoothDiscovery<String>()
        listOf("tv", "tv", "saved").forEach(scan::add)
        assertEquals(listOf("tv"), scan.nearby(listOf("saved")))
        scan.reset()
        assertTrue(scan.nearby(emptyList()).isEmpty())
    }

    @Test fun onlyUseSelectedPairedAndConnectedTv() {
        val scan = BluetoothDiscovery<String>()
        assertTrue(scan.select("tv"))
        assertFalse(scan.select("other"))
        assertFalse(scan.canUse("other", true, true))
        assertFalse(scan.canUse("tv", false, true))
        assertFalse(scan.canUse("tv", true, false))
        assertTrue(scan.canUse("tv", true, true))
        scan.retry()
        assertFalse(scan.canUse("tv", true, true))
        assertTrue(scan.select("other"))
    }
}

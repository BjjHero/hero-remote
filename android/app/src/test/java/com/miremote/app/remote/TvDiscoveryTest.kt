package com.miremote.app.remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.Closeable

class TvDiscoveryTest {
    @Test
    fun acceptsOnlyRemoteV2DnsSdType() {
        assertTrue(isTvService("_androidtvremote2._tcp"))
        assertTrue(isTvService("_ANDROIDTVREMOTE2._TCP.local."))
        assertFalse(isTvService("_androidtvremote._tcp."))
        assertFalse(isTvService("_androidtvremote2._udp."))
        assertFalse(isTvService("_androidtvremote2._tcp.example."))
    }

    @Test
    fun timeoutReturnsResolvedDevicesAndClosesResourcesExactlyOnce() {
        val scan = Harness()
        scan.start("first")
        assertEquals(10_000L, scan.delay)
        scan.events.resolved("first-tv", tv("Bedroom", "192.0.2.3"))
        scan.events.resolved("not-supported", tv("Other service", "192.0.2.4").copy(port = 6467))
        assertTrue(scan.results.isEmpty())
        scan.timeout()
        scan.timeout()
        scan.discovery.cancel()

        assertEquals(listOf(tv("Bedroom", "192.0.2.3")), scan.results.single().getOrThrow())
        assertEquals(1, scan.browseCloses)
        assertEquals(1, scan.timerCloses)
    }

    @Test
    fun deduplicatesAliasesAndUsesLatestAddressesWithoutMergingDistinctTvs() {
        val scan = Harness()
        scan.start("scan")
        scan.events.resolved("bedroom", tv("Bedroom", "192.0.2.2"))
        scan.events.resolved("bedroom", tv("Bedroom", "2001:db8::20", "192.0.2.20", "192.0.2.20"))
        scan.events.resolved("alias", tv("Bedroom (alias)", "192.0.2.20", "2001:db8::20"))
        scan.events.resolved("living", tv("Living room", "192.0.2.30"))
        scan.events.resolved("same-name", tv("Living room", "192.0.2.40"))
        scan.events.resolved("lost", tv("Kitchen", "192.0.2.50"))
        scan.events.lost("lost")
        scan.timeout()

        assertEquals(listOf(
            tv("Bedroom", "192.0.2.20", "2001:db8::20"),
            tv("Living room", "192.0.2.30"),
            tv("Living room", "192.0.2.40"),
        ), scan.results.single().getOrThrow())
    }

    @Test
    fun emptyScanCompletesNormally() {
        val scan = Harness()
        scan.start("scan")
        scan.timeout()
        assertEquals(emptyList<DiscoveredTv>(), scan.results.single().getOrThrow())
    }

    @Test
    fun publishesUniqueLiveResultsAndRemovalsBeforeTheTimeout() {
        val scan = Harness()
        val updates = mutableListOf<List<DiscoveredTv>>()
        scan.discovery.start("scan", update = { updates += it }) { scan.results += it }
        val bedroom = tv("Bedroom", "192.0.2.20")
        val living = tv("Living room", "192.0.2.30")

        scan.events.resolved("bedroom", bedroom)
        scan.events.resolved("alias", bedroom.copy(name = "Bedroom alias"))
        scan.events.resolved("living", living)
        scan.events.lost("living")
        assertEquals(listOf(listOf(bedroom), listOf(bedroom, living), listOf(bedroom)), updates)
        assertTrue(scan.results.isEmpty())

        scan.discovery.cancel("scan")
        scan.events.resolved("late", living)
        scan.timeout()
        assertEquals(3, updates.size)
        assertEquals("DISCOVERY_CANCELLED", scan.errorCode())
        assertEquals(1, scan.browseCloses)
    }

    @Test
    fun cancellationAndLateCallbacksCannotAffectAnotherScan() {
        val scan = Harness()
        scan.start("old")
        val oldEvents = scan.events
        val oldTimeout = scan.timeout
        scan.discovery.cancel("other")
        assertTrue(scan.results.isEmpty())
        scan.discovery.cancel("old")
        assertEquals("DISCOVERY_CANCELLED", scan.errorCode())
        scan.start("new")

        oldEvents.resolved("stale", tv("Old device", "192.0.2.2"))
        oldEvents.failed(DiscoveryException("Old error"))
        oldTimeout()
        scan.discovery.cancel("old")
        scan.events.resolved("new-device", tv("New device", "192.0.2.3"))
        scan.timeout()

        assertEquals(listOf(tv("New device", "192.0.2.3")), scan.results.last().getOrThrow())
        assertEquals(2, scan.results.size)
        assertEquals(2, scan.browseCloses)
        assertEquals(2, scan.timerCloses)
    }

    @Test
    fun permissionFailureReleasesResourcesAndPreservesItsErrorCode() {
        val scan = Harness()
        scan.start("scan")
        scan.events.failed(discoveryPermissionError())
        scan.timeout()
        assertEquals("DISCOVERY_PERMISSION", scan.errorCode())
        assertEquals(1, scan.browseCloses)
        assertEquals(1, scan.timerCloses)
    }

    @Test
    fun selectionPreservesTheCurrentSessionWithoutLookingUpOtherPins() {
        val target = selectDiscoveredTarget(listOf("192.0.2.20", "2001:db8::20"), "2001:db8::20") {
            error("A currently connected address needs no pin lookup")
        }
        assertEquals(DiscoveredTarget("2001:db8::20", "current"), target)
    }

    @Test
    fun selectionPrefersAnExactSavedAddressAndOtherwiseRequiresPairing() {
        val addresses = listOf("192.0.2.20", "2001:db8::20")
        val hasPin = setOf("192.0.2.99", "2001:db8::20")::contains
        assertEquals(DiscoveredTarget("2001:db8::20", "connect"), selectDiscoveredTarget(addresses, null, hasSavedPin = hasPin))
        assertEquals(DiscoveredTarget("192.0.2.20", "pair"), selectDiscoveredTarget(addresses, "192.0.2.99") { false })
        assertNull(selectDiscoveredTarget(emptyList(), null) { true })
    }

    @Test
    fun matchesEquivalentIpv6AddressesWithoutChangingThePinStorageKey() {
        val addresses = listOf("192.0.2.20", "2001:db8:0:0:0:0:0:20")
        val saved = "[2001:db8::20]"
        assertEquals(DiscoveredTarget(saved, "current"), selectDiscoveredTarget(addresses, saved) { false })
        assertEquals(DiscoveredTarget(saved, "connect"), selectDiscoveredTarget(addresses, null, saved) { it == saved })
        assertEquals(
            DiscoveredTarget("fe80::20%wlan0", "pair"),
            selectDiscoveredTarget(listOf("fe80::20%wlan0"), "fe80::20%wlan1", "fe80::20%wlan1") { false },
        )
    }

    private class Harness {
        lateinit var events: DiscoveryEvents
        lateinit var timeout: () -> Unit
        var delay = 0L
        var browseCloses = 0
        var timerCloses = 0
        val results = mutableListOf<Result<List<DiscoveredTv>>>()
        val discovery = TvDiscovery({ receiver ->
            events = receiver
            Closeable { browseCloses++ }
        }, { millis, action ->
            delay = millis
            timeout = action
            Closeable { timerCloses++ }
        })

        fun start(id: String) = discovery.start(id) { results += it }
        fun errorCode() = (results.single().exceptionOrNull() as DiscoveryException).code
    }

    private fun tv(name: String, vararg addresses: String) = DiscoveredTv(name, addresses.toList(), TV_REMOTE_PORT)
}

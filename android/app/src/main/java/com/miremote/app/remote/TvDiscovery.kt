package com.miremote.app.remote

import java.io.Closeable
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.Locale

internal const val TV_SERVICE_TYPE = "_androidtvremote2._tcp"
internal const val TV_REMOTE_PORT = 6466
internal const val DISCOVERY_TIMEOUT_MS = 10_000L
internal const val MAX_DISCOVERY_SERVICES = 64

internal fun isTvService(type: String?): Boolean =
    type?.trimEnd('.')?.lowercase(Locale.ROOT)?.removeSuffix(".local") == TV_SERVICE_TYPE

internal data class DiscoveredTv(val name: String, val addresses: List<String>, val port: Int)

internal class DiscoveryException(message: String, val code: String = "DISCOVERY_ERROR") : Exception(message)

internal fun interface DiscoveryBackend {
    fun start(events: DiscoveryEvents): Closeable
}

internal interface DiscoveryEvents {
    fun resolved(id: String, device: DiscoveredTv)
    fun lost(id: String)
    fun failed(error: DiscoveryException)
}

// Called on a single dispatcher, including backend events and the scheduled timeout.
internal class TvDiscovery(
    private val backend: DiscoveryBackend,
    private val schedule: (Long, () -> Unit) -> Closeable,
) {
    private var active: Scan? = null
    val isRunning: Boolean get() = active != null

    fun start(
        id: String,
        update: (List<DiscoveredTv>) -> Unit = {},
        result: (Result<List<DiscoveredTv>>) -> Unit,
    ) {
        if (active != null) {
            result(Result.failure(DiscoveryException("A device scan is already running", "DISCOVERY_BUSY")))
            return
        }
        val scan = Scan(id, update, result)
        active = scan
        scan.timeout = schedule(DISCOVERY_TIMEOUT_MS) { scan.finish(Result.success(scan.devices())) }
        try {
            val browse = backend.start(scan)
            if (active === scan) scan.browse = browse else browse.close()
        } catch (_: SecurityException) {
            scan.failed(discoveryPermissionError())
        } catch (error: DiscoveryException) {
            scan.failed(error)
        } catch (_: RuntimeException) {
            scan.failed(DiscoveryException("Android could not start device discovery. Try again or enter the TV IP address."))
        }
    }

    fun cancel(id: String? = null) {
        val scan = active ?: return
        if (id == null || id == scan.id) {
            scan.failed(DiscoveryException("Device scan cancelled", "DISCOVERY_CANCELLED"))
        }
    }

    private inner class Scan(
        val id: String,
        val update: (List<DiscoveredTv>) -> Unit,
        val result: (Result<List<DiscoveredTv>>) -> Unit,
    ) : DiscoveryEvents {
        private val records = linkedMapOf<String, DiscoveredTv>()
        private var published = emptyList<DiscoveredTv>()
        var timeout: Closeable? = null
        var browse: Closeable? = null

        override fun resolved(id: String, device: DiscoveredTv) {
            if (active === this && (id in records || records.size < MAX_DISCOVERY_SERVICES)) {
                if (device.port == TV_REMOTE_PORT && device.addresses.isNotEmpty()) records[id] = device
                else records.remove(id)
                publish()
            }
        }

        override fun lost(id: String) {
            if (active === this && records.remove(id) != null) publish()
        }

        override fun failed(error: DiscoveryException) = finish(Result.failure(error))

        private fun publish() {
            val devices = devices()
            if (devices == published) return
            published = devices
            update(devices)
        }

        fun finish(value: Result<List<DiscoveredTv>>) {
            if (active !== this) return
            active = null
            timeout?.close()
            browse?.close()
            records.clear()
            result(value)
        }

        fun devices(): List<DiscoveredTv> {
            return records.values
                .map { record ->
                    record.copy(addresses = record.addresses.distinct().sortedWith(compareBy({ ':' in it }, { it })))
                }
                .sortedBy { it.name.lowercase(Locale.ROOT) }
                .distinctBy(DiscoveredTv::addresses)
        }
    }
}

internal fun discoveryPermissionError() = DiscoveryException(
    "Android blocked local network discovery. Check Hero Remote’s permissions in Android Settings, or enter the TV IP address.",
    "DISCOVERY_PERMISSION",
)

internal data class DiscoveredTarget(val host: String, val action: String)

internal fun selectDiscoveredTarget(
    addresses: List<String>,
    activeHost: String?,
    lastSavedHost: String? = null,
    hasSavedPin: (String) -> Boolean,
): DiscoveredTarget? {
    val endpoints = addresses.map(::addressKey).toSet()
    if (activeHost != null && addressKey(activeHost) in endpoints) return DiscoveredTarget(activeHost, "current")
    if (lastSavedHost != null && addressKey(lastSavedHost) in endpoints && hasSavedPin(lastSavedHost)) {
        return DiscoveredTarget(lastSavedHost, "connect")
    }
    addresses.firstOrNull(hasSavedPin)?.let { return DiscoveredTarget(it, "connect") }
    return addresses.firstOrNull()?.let { DiscoveredTarget(it, "pair") }
}

// Keep the original storage key while recognizing equivalent IPv6 spellings.
private fun addressKey(host: String): String {
    val address = host.trim().removeSurrounding("[", "]").lowercase(Locale.ROOT)
    if (':' !in address) return address
    return try {
        val numeric = InetAddress.getByName(address.substringBefore('%')).hostAddress
        val zone = address.substringAfter('%', "")
        if (zone.isEmpty()) numeric else "$numeric%$zone"
    } catch (_: UnknownHostException) {
        address
    }
}

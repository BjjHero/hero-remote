package com.miremote.app.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.ext.SdkExtensions
import androidx.annotation.RequiresExtension
import java.io.Closeable
import java.net.Inet6Address
import java.net.InetAddress
import java.util.Locale
import java.util.concurrent.Executor

@Suppress("DEPRECATION")
internal class NsdTvDiscovery(private val context: Context, private val handler: Handler) : DiscoveryBackend {
    private val executor = Executor { handler.post(it) }
    private val nsd by lazy { context.getSystemService(NsdManager::class.java) }
    private val connectivity by lazy { context.getSystemService(ConnectivityManager::class.java) }
    private val tExtension = if (Build.VERSION.SDK_INT >= 33) SdkExtensions.getExtensionVersion(33) else 0
    private var browse: Browse? = null
    // Older NSD permits only one outstanding resolution for this manager, even across scans.
    private var resolving = false

    override fun start(events: DiscoveryEvents): Closeable {
        val manager = nsd ?: throw DiscoveryException("Device discovery is unavailable on this Android device.")
        val wifi = connectivity?.let { connections ->
            (listOfNotNull(connections.activeNetwork) + connections.allNetworks).firstOrNull { network ->
                val capabilities = connections.getNetworkCapabilities(network)
                capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true &&
                    !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            }
        } ?: throw DiscoveryException(
            "Connect this phone to the same Wi-Fi network as the TV, or enter the TV IP address.",
            "DISCOVERY_NO_WIFI",
        )

        val current = Browse(manager, wifi, events)
        browse = current
        try {
            current.start()
        } catch (error: RuntimeException) {
            current.close()
            throw error
        }
        return current
    }

    private inner class Browse(
        val manager: NsdManager,
        val wifi: Network,
        val events: DiscoveryEvents,
    ) : Closeable {
        private val names = mutableSetOf<String>()
        private val queued = linkedMapOf<String, NsdServiceInfo>()
        private val tracking = mutableMapOf<String, ServiceTracking>()
        private var lock: WifiManager.MulticastLock? = null
        private var listening = false
        private var closed = false

        private val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = dispatch {
                if (closed) stopBrowsing()
            }

            override fun onServiceFound(info: NsdServiceInfo) = dispatch {
                if (closed || !isTvService(info.serviceType) || names.size >= MAX_DISCOVERY_SERVICES) return@dispatch
                val id = info.serviceName.orEmpty().lowercase(Locale.ROOT)
                if (id.isBlank() || !names.add(id)) return@dispatch
                if (tExtension >= 7) trackService(id, info)
                else {
                    queued[id] = info
                    resolveNextLegacy()
                }
            }

            override fun onServiceLost(info: NsdServiceInfo) = dispatch {
                val id = info.serviceName.orEmpty().lowercase(Locale.ROOT)
                names.remove(id)
                queued.remove(id)
                tracking.remove(id)?.cleanup?.close()
                events.lost(id)
            }

            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = dispatch {
                listening = false
                if (!closed) events.failed(nsdError(errorCode))
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = dispatch {
                if (!closed) events.failed(nsdError(errorCode))
            }

            override fun onDiscoveryStopped(serviceType: String) = dispatch {
                listening = false
                if (!closed) events.failed(DiscoveryException("Android stopped device discovery. Try again."))
            }
        }

        fun start() {
            if (tExtension < 7) {
                lock = context.getSystemService(WifiManager::class.java)?.createMulticastLock("MiRemoteDiscovery")
                    ?.apply {
                        setReferenceCounted(false)
                        acquire()
                    }
            }
            if (tExtension >= 3) manager.discoverServices(TV_SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, wifi, executor, listener)
            else manager.discoverServices(TV_SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
            listening = true
        }

        // Modern NSD tracks updates so late IPv6 addresses and lost services are reflected.
        @RequiresExtension(extension = 33, version = 7)
        private fun trackService(id: String, info: NsdServiceInfo) {
            val callback = object : NsdManager.ServiceInfoCallback {
                override fun onServiceUpdated(service: NsdServiceInfo) {
                    if (tracking[id]?.callback === this) report(id, service, service.hostAddresses)
                }

                override fun onServiceLost() {
                    if (tracking[id]?.callback === this) events.lost(id)
                }

                override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                    if (tracking[id]?.callback !== this) return
                    tracking.remove(id)
                    names.remove(id)
                    resolutionFailed(errorCode)
                }

                override fun onServiceInfoCallbackUnregistered() = Unit
            }
            try {
                manager.registerServiceInfoCallback(info, executor, callback)
                tracking[id] = ServiceTracking(callback, Closeable {
                    runCatching { manager.unregisterServiceInfoCallback(callback) }
                })
            } catch (_: SecurityException) {
                events.failed(discoveryPermissionError())
            } catch (_: RuntimeException) {
                events.failed(DiscoveryException("Android could not resolve TV devices. Try again or enter the TV IP address."))
            }
        }

        fun resolveNextLegacy() {
            if (closed || resolving) return
            val (id, info) = queued.entries.firstOrNull() ?: return
            queued.remove(id)
            resolving = true
            val callback = object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = dispatch {
                    if (!closed && id in names) resolutionFailed(errorCode)
                    resolved()
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) = dispatch {
                    if (!closed && id in names && id !in queued) report(id, serviceInfo, listOfNotNull(serviceInfo.host))
                    resolved()
                }

                private fun resolved() {
                    resolving = false
                    browse?.resolveNextLegacy()
                }
            }
            try {
                manager.resolveService(info, callback)
            } catch (_: SecurityException) {
                resolving = false
                events.failed(discoveryPermissionError())
            } catch (_: RuntimeException) {
                resolving = false
                events.failed(DiscoveryException("Android could not resolve TV devices. Try again or enter the TV IP address."))
            }
        }

        private fun report(id: String, info: NsdServiceInfo, hosts: List<InetAddress>) {
            val addresses = hosts.asSequence()
                .filterNot { it.isAnyLocalAddress || it.isLoopbackAddress || it.isMulticastAddress }
                .mapNotNull { address ->
                    val text = address.hostAddress ?: return@mapNotNull null
                    if (address !is Inet6Address || !address.isLinkLocalAddress || '%' in text) text
                    else connectivity?.getLinkProperties(wifi)?.interfaceName?.let { "$text%$it" }
                }.distinct().take(8).toList()
            events.resolved(id, DiscoveredTv(info.serviceName.orEmpty().ifBlank { "Android TV" }, addresses, info.port))
        }

        private fun resolutionFailed(code: Int) {
            // A single service can vanish before resolution. Keep browsing unless permission is denied.
            if (code == NSD_PERMISSION_DENIED) events.failed(discoveryPermissionError())
        }

        override fun close() {
            closed = true
            if (browse === this) browse = null
            queued.clear()
            names.clear()
            tracking.values.forEach { it.cleanup.close() }
            tracking.clear()
            if (listening) stopBrowsing()
            listening = false
            lock?.let { multicast -> runCatching { if (multicast.isHeld) multicast.release() } }
            lock = null
        }

        private fun stopBrowsing() {
            runCatching { manager.stopServiceDiscovery(listener) }
        }
    }

    private data class ServiceTracking(val callback: Any, val cleanup: Closeable)

    private fun dispatch(action: () -> Unit) {
        handler.post { action() }
    }

    private fun nsdError(code: Int) = if (code == NSD_PERMISSION_DENIED) discoveryPermissionError()
    else DiscoveryException("Android could not browse for TVs. Try again or enter the TV IP address.")

    private companion object {
        // NsdManager.FAILURE_PERMISSION_DENIED was added after the current compile SDK.
        const val NSD_PERMISSION_DENIED = 7
    }
}

package com.miremote.app

internal class BluetoothDiscovery<T : Any> {
    private val found = linkedSetOf<T>()
    var selected: T? = null
        private set

    fun reset() {
        found.clear()
        selected = null
    }

    fun add(device: T) { if (selected == null) found.add(device) }
    fun nearby(paired: Collection<T>) = found.filterNot { it in paired }

    fun select(device: T): Boolean {
        if (selected != null) return false
        selected = device
        return true
    }

    // A saved address is only a hint. Android's current bond list is authoritative.
    fun selectSaved(address: String?, paired: List<T>, addressOf: (T) -> String): T? {
        if (address.isNullOrBlank()) return null
        val device = paired.singleOrNull { addressOf(it) == address } ?: return null
        return device.takeIf { select(it) }
    }

    fun retry() { selected = null }
    fun canUse(device: T, paired: Boolean, connected: Boolean) = selected == device && paired && connected
}

package com.miremote.app.remote

import android.content.SharedPreferences
import java.util.UUID

// Addresses stay in Android storage. The UI only needs an opaque ID for Bluetooth-only TVs.
internal class TvLinks(private val prefs: SharedPreferences) {
    private val prefix = "tv.link."
    fun migrate(savedHost: String?) {
        if (prefs.contains("tv.migrated")) return
        val address = prefs.getString("last_tv", null)
        val host = prefs.getString("wifi_host", null) ?: savedHost
        val edit = prefs.edit().putBoolean("tv.migrated", true)
        if (address != null) {
            val id = host?.let { "wifi:$it" } ?: "bt:legacy"
            edit.putString(prefix + id, address).putString("tv.selected", id)
                .putBoolean("tv.auto.$id", prefs.getBoolean("automatic", true))
        }
        edit.apply()
    }

    fun address(id: String) = prefs.getString(prefix + id, null)
    fun selected() = prefs.getString("tv.selected", null)
    fun automatic(id: String) = prefs.getBoolean("tv.auto.$id", true)
    fun setAutomatic(id: String, enabled: Boolean) = prefs.edit().putBoolean("tv.auto.$id", enabled).apply()
    fun select(id: String) {
        prefs.edit().putString("tv.selected", id).putString("last_tv", address(id)).apply()
    }

    fun link(address: String, host: String?): String {
        val owner = prefs.all.entries.firstOrNull { it.key.startsWith(prefix) && it.value == address }
            ?.key?.removePrefix(prefix)
        val id = chooseProfile(owner, host, host != null && this.address("wifi:$host") != null)
        prefs.edit().putString(prefix + id, address).apply()
        return id
    }

    fun forget(id: String) {
        val edit = prefs.edit().remove(prefix + id).remove("tv.auto.$id")
        if (id == selected()) edit.remove("tv.selected").remove("last_tv").remove("wifi_host")
        edit.apply()
    }
}

internal fun chooseProfile(owner: String?, host: String?, occupied: Boolean = false): String =
    owner ?: host?.takeUnless { occupied }?.let { "wifi:$it" } ?: "bt:" + UUID.randomUUID()

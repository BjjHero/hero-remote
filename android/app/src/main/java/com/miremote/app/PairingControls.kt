package com.miremote.app

import android.os.Binder
import com.miremote.app.remote.RemoteKey

// Local to the two activities. No exported receiver or synthetic key events.
internal class PairingControls(
    val available: () -> Boolean,
    val press: (RemoteKey, (Boolean) -> Unit) -> Unit
) : Binder()

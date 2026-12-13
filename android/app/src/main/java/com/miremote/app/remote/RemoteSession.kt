package com.miremote.app.remote

import java.io.IOException

// Field numbers from androidtvremote2's remotemessage.proto.
internal class RemoteSession(
    private val frames: ProtoFrames,
    private val diagnostic: (String) -> Unit = {},
) {
    private var features = 0L
    private var active = false
    private var loggedPing = false
    private var lastPressId = 0

    // SetActive is the TV's confirmation that the configured features are ready.
    // Field 40 (RemoteStart in the schema) is a separate power-state notification.
    fun readMessage(): Boolean {
        val message = frames.read()
        message.bytes(ERROR)?.let { error ->
            val code = ProtoFields(error).integer(1) ?: 0L
            diagnostic("TV reported a remote protocol error")
            throw TvRemoteException("TV rejected remote negotiation or a command (code $code).", "REMOTE_PROTOCOL")
        }
        message.bytes(CONFIGURE)?.let { configure ->
            val offered = ProtoFields(configure).integer(1) ?: 0L
            features = offered and (PING or KEY or POWER or VOLUME)
            diagnostic("Remote Configure received")
            if (features and KEY == 0L) {
                throw TvRemoteException("TV does not offer remote keys. Update Android TV Remote Service.", "REMOTE_NO_KEYS")
            }
            active = false
            frames.write(proto {
                bytes(CONFIGURE, proto {
                    integer(1, features)
                    bytes(2, proto {
                        integer(3, 1)
                        string(4, "1")
                        string(5, "atvremote")
                        string(6, "1.0.0")
                    })
                })
            })
            diagnostic("Remote Configure reply sent")
        }
        if (message.bytes(SET_ACTIVE) != null) {
            if (features == 0L) throw IOException("TV did not configure the remote session")
            frames.write(proto { bytes(SET_ACTIVE, proto { integer(1, features) }) })
            active = true
            diagnostic("Remote SetActive received and acknowledged")
        }
        message.bytes(PING_REQUEST)?.let { ping ->
            val sequence = ProtoFields(ping).integer(1) ?: 0L
            frames.write(proto { bytes(PING_RESPONSE, proto { integer(1, sequence) }) })
            if (!loggedPing) {
                diagnostic("Remote heartbeat received and answered")
                loggedPing = true
            }
        }
        if (message.bytes(START) != null) diagnostic("Remote power state received")
        return active
    }

    // Only the bridge worker calls this method. If a write fails after the TV
    // received the key, committing the press ID first prevents a second write.
    fun sendKey(key: RemoteKey, pressId: Int) {
        if (pressId <= lastPressId) return
        lastPressId = pressId
        frames.write(proto {
            bytes(KEY_INJECT, proto {
                integer(1, key.code.toLong())
                integer(2, SHORT_PRESS)
            })
        })
    }

    private companion object {
        const val CONFIGURE = 1
        const val SET_ACTIVE = 2
        const val ERROR = 3
        const val PING_REQUEST = 8
        const val PING_RESPONSE = 9
        const val KEY_INJECT = 10
        const val START = 40
        const val PING = 1L
        const val KEY = 2L
        const val POWER = 32L
        const val VOLUME = 64L
        const val SHORT_PRESS = 3L
    }
}

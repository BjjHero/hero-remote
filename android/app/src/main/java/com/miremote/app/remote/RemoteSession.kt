package com.miremote.app.remote

import java.io.IOException

// Field numbers from androidtvremote2's remotemessage.proto.
internal class RemoteSession(
    private val frames: ProtoFrames,
    private val diagnostic: (String) -> Unit = {},
) {
    @Volatile private var features = 0L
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
            features = offered and (PING or KEY or IME or POWER or VOLUME or APP_LINK)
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
        if (features and IME != 0L) updateFocus(message)
        if (message.bytes(START) != null) diagnostic("Remote power state received")
        return active
    }

    // Only the bridge worker calls this method. If a write fails after the TV
    // received the key, committing the press ID first prevents a second write.
    fun sendKey(key: RemoteKey, pressId: Int) {
        if (pressId <= lastPressId) return
        lastPressId = pressId
        sendNavigation(key)
    }

    // Pairing-screen taps are serialized on the same worker but have no WebView press ID.
    fun sendNavigation(key: RemoteKey) {
        frames.write(proto {
            bytes(KEY_INJECT, proto {
                integer(1, key.code.toLong())
                integer(2, SHORT_PRESS)
            })
        })
    }

    fun seek(forward: Boolean, pressed: Boolean) {
        val code = if (forward) android.view.KeyEvent.KEYCODE_MEDIA_FAST_FORWARD
            else android.view.KeyEvent.KEYCODE_MEDIA_REWIND
        frames.write(proto {
            bytes(KEY_INJECT, proto {
                integer(1, code.toLong())
                integer(2, if (pressed) 1L else 2L) // START_LONG / END_LONG
            })
        })
    }

    // Read only the focus counters. Never retain the TV field's text.
    private data class Focus(val ime: Long = 0, val field: Long = 0,
                             val appKnown: Boolean = false, val fieldKnown: Boolean = false)
    @Volatile private var focus = Focus()

    private fun updateFocus(message: ProtoFields) {
        message.bytes(20)?.let {
            val status = ProtoFields(it)
            val ime = status.bytes(1)?.let { info -> ProtoFields(info).integer(1) } ?: 0
            val field = status.bytes(2)?.let { info -> ProtoFields(info).integer(1) } ?: 0
            focus = Focus(ime, field, ime != 0L, field != 0L)
        }
        message.bytes(22)?.let { ProtoFields(it).bytes(2) }?.let {
            focus = focus.copy(field = ProtoFields(it).integer(1) ?: 0, fieldKnown = true)
        }
        message.bytes(21)?.let {
            val batch = ProtoFields(it)
            focus = focus.copy(
                ime = if (focus.appKnown) focus.ime else batch.integer(1) ?: 0,
                field = if (focus.fieldKnown) focus.field else batch.integer(2) ?: 0
            )
        }
    }

    fun insertText(text: String) {
        if (features and IME == 0L) throw TvRemoteException("Keyboard input unavailable", "NO_IME")
        if (text.isEmpty() || text.length > 512 || text.any { it.isISOControl() })
            throw TvRemoteException("Invalid text", "INVALID_TEXT")
        val current = focus
        val end = text.length.toLong()
        frames.write(proto {
            bytes(21, proto {
                integer(1, current.ime)
                integer(2, current.field)
                bytes(3, proto {
                    integer(1, 1L)
                    bytes(2, proto {
                        integer(1, end)
                        integer(2, end)
                        string(3, text)
                    })
                })
            })
        })
    }

    fun typeSearchCharacter(c: Char) {
        val code = when (c) {
            in 'a'..'z' -> android.view.KeyEvent.KEYCODE_A + (c - 'a')
            in '0'..'9' -> android.view.KeyEvent.KEYCODE_0 + (c - '0')
            ' ' -> android.view.KeyEvent.KEYCODE_SPACE
            '\b' -> android.view.KeyEvent.KEYCODE_DEL
            '\n' -> android.view.KeyEvent.KEYCODE_ENTER
            '.' -> android.view.KeyEvent.KEYCODE_PERIOD
            ',' -> android.view.KeyEvent.KEYCODE_COMMA
            '/' -> android.view.KeyEvent.KEYCODE_SLASH
            '-' -> android.view.KeyEvent.KEYCODE_MINUS
            '=' -> android.view.KeyEvent.KEYCODE_EQUALS
            '@' -> android.view.KeyEvent.KEYCODE_AT
            '+' -> android.view.KeyEvent.KEYCODE_PLUS
            ';' -> android.view.KeyEvent.KEYCODE_SEMICOLON
            '\'' -> android.view.KeyEvent.KEYCODE_APOSTROPHE
            '#' -> android.view.KeyEvent.KEYCODE_POUND
            '*' -> android.view.KeyEvent.KEYCODE_STAR
            else -> throw TvRemoteException("Unsupported search character", "INVALID_KEY")
        }
        frames.write(proto {
            bytes(KEY_INJECT, proto {
                integer(1, code.toLong())
                integer(2, SHORT_PRESS)
            })
        })
    }

    fun launchYouTube(query: String? = null) {
        if (features and APP_LINK == 0L) throw TvRemoteException(
            "This TV does not support app shortcuts.", "NO_APP_LINK"
        )
        val url = if (query == null) "https://www.youtube.com" else {
            if (query.isBlank() || query.length > 200)
                throw TvRemoteException("Say a shorter YouTube search.", "INVALID_QUERY")
            "https://www.youtube.com/results?search_query=" +
                java.net.URLEncoder.encode(query.trim(), "UTF-8").replace("+", "%20")
        }
        frames.write(proto { bytes(90, proto { string(1, url) }) })
    }

    private companion object {
        const val APP_LINK = 512L
        const val CONFIGURE = 1
        const val SET_ACTIVE = 2
        const val ERROR = 3
        const val PING_REQUEST = 8
        const val PING_RESPONSE = 9
        const val KEY_INJECT = 10
        const val START = 40
        const val PING = 1L
        const val KEY = 2L
        const val IME = 4L
        const val POWER = 32L
        const val VOLUME = 64L
        const val SHORT_PRESS = 3L
    }
}

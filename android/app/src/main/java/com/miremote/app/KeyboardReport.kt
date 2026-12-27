package com.miremote.app

import com.miremote.app.remote.RemoteKey
import com.miremote.app.remote.RemoteKey.*

internal fun sendTap(key: RemoteKey, send: (Int, ByteArray) -> Boolean): Boolean {
    val usage = when (key) {
        UP -> 0x52
        DOWN -> 0x51
        LEFT -> 0x50
        RIGHT -> 0x4f
        OK -> 0x28
        MENU -> 0x65
        DIGIT_0 -> 0x27
        DIGIT_1, DIGIT_2, DIGIT_3, DIGIT_4, DIGIT_5,
        DIGIT_6, DIGIT_7, DIGIT_8, DIGIT_9 -> 0x1e + key.ordinal - DIGIT_1.ordinal
        else -> null
    }
    val report = if (usage != null) {
        ByteArray(8).apply { this[2] = usage.toByte() }
    } else {
        val consumer = when (key) {
            POWER -> 0x30
            SLEEP -> 0x32
            BACK -> 0x224
            HOME -> 0x223
            VOLUME_UP -> 0xe9
            VOLUME_DOWN -> 0xea
            MUTE -> 0xe2
            PLAY_PAUSE -> 0xcd
            PREVIOUS -> 0xb6
            NEXT -> 0xb5
            else -> error("Missing Bluetooth mapping for $key")
        }
        byteArrayOf(consumer.toByte(), (consumer shr 8).toByte())
    }
    val id = if (usage != null) 1 else 2
    val pressed = send(id, report)
    val released = send(id, ByteArray(report.size))
    return pressed && released
}

// HID Consumer page: Fast Forward / Rewind. Release with an empty usage.
internal fun seekReport(forward: Boolean, pressed: Boolean): ByteArray =
    if (pressed) byteArrayOf((if (forward) 0xb3 else 0xb4).toByte(), 0) else ByteArray(2)

internal fun sendCharacter(c: Char, send: (ByteArray) -> Boolean): Boolean {
    // US physical keyboard usages. Byte zero contains the modifier bits.
    val plain = "1234567890-=[]\\;'\u0060,./"
    val shifted = "!@#$%^&*()_+{}|:\"~<>?"
    val punctuation = intArrayOf(45, 46, 47, 48, 49, 51, 52, 53, 54, 55, 56)
    val index = plain.indexOf(c).takeIf { it >= 0 } ?: shifted.indexOf(c)
    val usage = when (c) {
        in 'a'..'z' -> 4 + (c - 'a')
        in 'A'..'Z' -> 4 + (c - 'A')
        ' ' -> 0x2c
        '\b' -> 0x2a
        '\n' -> 0x28
        else -> when {
            index < 0 -> return false
            index < 10 -> 0x1e + index
            else -> punctuation[index - 10]
        }
    }
    val pressed = send(ByteArray(8).apply {
        if (c in 'A'..'Z' || c in shifted) this[0] = 2
        this[2] = usage.toByte()
    })
    val released = send(ByteArray(8))
    return pressed && released
}

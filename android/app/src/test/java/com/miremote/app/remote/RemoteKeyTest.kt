package com.miremote.app.remote

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream

class RemoteKeyTest {
    @Test
    fun encodesEveryControlAsOneShortPress() {
        val expectedKeyCodes = mapOf(
            RemoteKey.POWER to "1a",
            RemoteKey.SLEEP to "df01",
            RemoteKey.UP to "13",
            RemoteKey.DOWN to "14",
            RemoteKey.LEFT to "15",
            RemoteKey.RIGHT to "16",
            RemoteKey.OK to "17",
            RemoteKey.BACK to "04",
            RemoteKey.HOME to "03",
            RemoteKey.MENU to "52",
            RemoteKey.VOLUME_UP to "18",
            RemoteKey.VOLUME_DOWN to "19",
            RemoteKey.MUTE to "a401",
            RemoteKey.PLAY_PAUSE to "55",
            RemoteKey.PREVIOUS to "58",
            RemoteKey.NEXT to "57",
            RemoteKey.DIGIT_0 to "07",
            RemoteKey.DIGIT_1 to "08",
            RemoteKey.DIGIT_2 to "09",
            RemoteKey.DIGIT_3 to "0a",
            RemoteKey.DIGIT_4 to "0b",
            RemoteKey.DIGIT_5 to "0c",
            RemoteKey.DIGIT_6 to "0d",
            RemoteKey.DIGIT_7 to "0e",
            RemoteKey.DIGIT_8 to "0f",
            RemoteKey.DIGIT_9 to "10",
        )
        assertEquals(RemoteKey.entries.toSet(), expectedKeyCodes.keys)

        for ((key, code) in expectedKeyCodes) {
            val outgoing = ByteArrayOutputStream()
            session(outgoing).sendKey(key, 1)
            val header = if (code.length == 2) "06520408" else "07520508"
            assertArrayEquals(key.name, hex("${header}${code}1003"), outgoing.toByteArray())
        }
    }

    @Test
    fun encodesPowerAsOneShortPressOfAndroidKey26() {
        val outgoing = ByteArrayOutputStream()
        session(outgoing).sendKey(RemoteKey.POWER, 1)

        assertEquals(26, RemoteKey.POWER.code)
        assertArrayEquals(hex("065204081a1003"), outgoing.toByteArray())
    }

    @Test
    fun acceptsDistinctPressesOfTheSameKeyAndIgnoresDuplicateOrStaleIds() {
        val outgoing = ByteArrayOutputStream()
        val remote = session(outgoing)

        remote.sendKey(RemoteKey.OK, 1)
        remote.sendKey(RemoteKey.OK, 1)
        remote.sendKey(RemoteKey.OK, 2)
        remote.sendKey(RemoteKey.OK, 1)

        assertArrayEquals(hex("0652040817100306520408171003"), outgoing.toByteArray())
    }

    @Test
    fun neverRepeatsAnAttemptWhenTheWriteMayHaveReachedTheTv() {
        val outgoing = ByteArrayOutputStream()
        val remote = session(object : OutputStream() {
            override fun write(value: Int) {
                outgoing.write(value)
            }

            override fun flush() {
                throw IOException("Connection lost after write")
            }
        })

        assertThrows(IOException::class.java) { remote.sendKey(RemoteKey.POWER, 1) }
        remote.sendKey(RemoteKey.POWER, 1)

        assertArrayEquals(hex("065204081a1003"), outgoing.toByteArray())
    }

    private fun session(output: OutputStream) = RemoteSession(ProtoFrames(byteArrayOf().inputStream(), output))

    private fun hex(value: String): ByteArray = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}

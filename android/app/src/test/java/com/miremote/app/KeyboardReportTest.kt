package com.miremote.app

import org.junit.Assert.*
import org.junit.Test
import com.miremote.app.remote.RemoteKey

class KeyboardReportTest {
    @Test fun keyboardReportsHaveCorrectModifiersAndReleases() {
        val reports = mutableListOf<Int>()
        for (c in "az 90") check(sendCharacter(c) { reports.add(it[2].toInt()) })
        check(!sendCharacter('é') { error("Unsupported key") })
        for (c in ' '..'~') {
            val packets = mutableListOf<ByteArray>()
            assertTrue(sendCharacter(c) { packets.add(it) })
            assertEquals(2, packets.size)
            assertArrayEquals(ByteArray(8), packets.last())
        }
        for ((c, expected) in listOf('A' to 4, '@' to 31, ':' to 51, '?' to 56, '_' to 45)) {
            val packets = mutableListOf<ByteArray>()
            sendCharacter(c) { packets.add(it) }
            assertEquals(2, packets.first()[0].toInt())
            assertEquals(expected, packets.first()[2].toInt())
        }
        val editKeys = mutableListOf<Int>()
        for (c in listOf(8.toChar(), 10.toChar())) sendCharacter(c) { editKeys.add(it[2].toInt()) }
        assertEquals(listOf(42, 0, 40, 0), editKeys)
        check(reports == listOf(4, 0, 29, 0, 44, 0, 38, 0, 39, 0))
    }

    @Test fun seekUsesConsumerUsagesAndReleases() {
        assertArrayEquals(byteArrayOf(0xb3.toByte(), 0), seekReport(true, true))
        assertArrayEquals(byteArrayOf(0xb4.toByte(), 0), seekReport(false, true))
        assertArrayEquals(ByteArray(2), seekReport(false, false))
        assertArrayEquals(ByteArray(2), seekReport(true, false))
    }

    @Test fun sendsOneKeyThenNeutralReport() {
        val unique = mutableSetOf<List<Byte>>()
        for (key in RemoteKey.entries) {
            val reports = mutableListOf<Pair<Int, ByteArray>>()
            assertTrue(sendTap(key) { id, bytes -> reports.add(id to bytes) })
            assertEquals(2, reports.size)
            val (id, data) = reports.first()
            assertTrue(unique.add(data.toList()))
            assertEquals(if (id == 1) 8 else 2, data.size)
            assertEquals(id, reports.last().first)
            assertArrayEquals(ByteArray(data.size), reports.last().second)
            if (key == RemoteKey.SLEEP) assertArrayEquals(byteArrayOf(0x32, 0), data)
            if (key == RemoteKey.BACK) assertArrayEquals(byteArrayOf(0x24, 2), data)
            if (key == RemoteKey.OK) assertEquals(0x28, data[2].toInt())
        }
        assertEquals(26, unique.size)
    }

    @Test fun attemptsReleaseAfterFailureAndReportsEitherFailure() {
        for (fail in 1..2) {
            var calls = 0
            assertFalse(sendTap(RemoteKey.OK) { _, _ -> ++calls != fail })
            assertEquals(2, calls)
        }
    }
}

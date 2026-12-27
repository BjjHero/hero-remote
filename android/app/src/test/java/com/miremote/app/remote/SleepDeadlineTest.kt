package com.miremote.app.remote

import org.junit.Assert.*
import org.junit.Test

class SleepDeadlineTest {
    @Test fun checksBoundsAndUsesElapsedTime() {
        for (minutes in listOf(-1, 0, 721)) assertThrows(IllegalArgumentException::class.java) {
            SleepDeadline.start("tv", minutes, 30L)
        }
        assertEquals(43_200_000L, SleepDeadline.start("tv", 720, 30L).remaining(30L))
        val timer = SleepDeadline.start("tv", 1, 500L)
        assertEquals(60500L, timer.due)
        assertEquals(0L, timer.remaining(61000L))
    }
    @Test fun neverSleepEarlyOrOnAReplacementConnection() {
        val timer = SleepDeadline.start("tv", 15, 0L)
        assertFalse(timer.maySend(null, timer.due))
        assertFalse(timer.maySend("other", timer.due))
        assertFalse(timer.maySend("tv", timer.due - 1))
        assertTrue(timer.maySend("tv", timer.due))
        assertFalse(timer.maySend("tv", timer.due + 300001L))
        assertNotEquals(timer.token, SleepDeadline.start("tv", 15, 0L).token)
    }
}

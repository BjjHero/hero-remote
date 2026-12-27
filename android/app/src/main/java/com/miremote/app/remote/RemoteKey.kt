package com.miremote.app.remote

import android.view.KeyEvent

// Remote v2 uses Android key codes for its RemoteKeyCode enum.
internal enum class RemoteKey(val code: Int) {
    POWER(KeyEvent.KEYCODE_POWER),
    UP(KeyEvent.KEYCODE_DPAD_UP),
    DOWN(KeyEvent.KEYCODE_DPAD_DOWN),
    LEFT(KeyEvent.KEYCODE_DPAD_LEFT),
    RIGHT(KeyEvent.KEYCODE_DPAD_RIGHT),
    OK(KeyEvent.KEYCODE_DPAD_CENTER),
    BACK(KeyEvent.KEYCODE_BACK),
    HOME(KeyEvent.KEYCODE_HOME),
    MENU(KeyEvent.KEYCODE_MENU),
    VOLUME_UP(KeyEvent.KEYCODE_VOLUME_UP),
    VOLUME_DOWN(KeyEvent.KEYCODE_VOLUME_DOWN),
    MUTE(KeyEvent.KEYCODE_VOLUME_MUTE),
    PLAY_PAUSE(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE),
    PREVIOUS(KeyEvent.KEYCODE_MEDIA_PREVIOUS),
    NEXT(KeyEvent.KEYCODE_MEDIA_NEXT),
    DIGIT_0(KeyEvent.KEYCODE_0),
    DIGIT_1(KeyEvent.KEYCODE_1),
    DIGIT_2(KeyEvent.KEYCODE_2),
    DIGIT_3(KeyEvent.KEYCODE_3),
    DIGIT_4(KeyEvent.KEYCODE_4),
    DIGIT_5(KeyEvent.KEYCODE_5),
    DIGIT_6(KeyEvent.KEYCODE_6),
    DIGIT_7(KeyEvent.KEYCODE_7),
    DIGIT_8(KeyEvent.KEYCODE_8),
    DIGIT_9(KeyEvent.KEYCODE_9),
    SLEEP(KeyEvent.KEYCODE_SLEEP),
}

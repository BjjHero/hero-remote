# Hero Remote · Graphite Edition

**Your TV. Your control.**

Turn your Android phone into a remote for Android TV or Google TV. If Wi-Fi drops, a paired Mi TV Stick can stay within reach over Bluetooth. You can use the remote to change the stick’s network settings.

**[Download Hero Remote BT 2.7.5 for Android ↓](https://github.com/BjjHero/hero-remote/releases/download/v2.7.5/Hero-Remote-2.7.5.apk)** · [Release notes](https://github.com/BjjHero/hero-remote/releases/tag/v2.7.5) · [SHA-256](https://github.com/BjjHero/hero-remote/releases/download/v2.7.5/Hero-Remote-2.7.5.apk.sha256)

**Pre-release.** This debug-signed APK updates matching Hero Remote BT installations. It installs alongside the [stable Wi-Fi edition 1.0.0](https://github.com/BjjHero/hero-remote/releases/tag/v1.0.0). The two apps keep separate pairings.

[Setup](#connect-over-wi-fi-and-bluetooth) · [Compatibility](#compatibility) · [Verify the APK](docs/RELEASE.md) · [2.8 testing plan](docs/ROADMAP.md) · [Project story](https://bjjhero.dev/projects/hero-remote.html)

## Your remote, two ways to connect

- **Keep control during an outage.** Pair both ways once, choose a preferred connection for each TV and let automatic fallback try the other one. New TVs default to On. Existing Off settings stay off.
- **Navigate and search.** Hold OK for the touchpad, use your phone’s volume buttons, type with the keyboard or hold YouTube for voice search. Direct YouTube launch requires Wi-Fi.
- **Make it yours.** Save multiple TVs, teach app shortcuts, change the button layout and haptics, add a home-screen widget and set a sleep timer.
- **Check the connection.** Inspect session status or choose Performance, Balanced or Battery saver. Tap a warning to dismiss it without moving the controls.

No ads, accounts or project-operated servers. Optional voice input uses your Android speech provider, which may process audio online.

| Remote | Touchpad | TV keyboard |
| :---: | :---: | :---: |
| <img src="assets/screenshots/275-remote.png" width="224" alt="Hero Remote on Wi-Fi"> | <img src="assets/screenshots/275-touchpad.png" width="224" alt="Touchpad over Bluetooth"> | <img src="assets/screenshots/275-keyboard.png" width="224" alt="Compose and Instant typing"> |

| Personalization | Sleep timer | Connection & battery |
| :---: | :---: | :---: |
| <img src="assets/screenshots/275-personalization.png" width="224" alt="Layout, appearance and haptic feedback"> | <img src="assets/screenshots/275-sleep.png" width="224" alt="Sleep timer presets and custom time"> | <img src="assets/screenshots/275-diagnostics.png" width="224" alt="Balanced power mode and connection snapshot"> |

Screenshots show the packaged 2.7.5 interface with simulated TV data. The [72-hour hardware study](https://github.com/BjjHero/hero-remote/milestone/1) is planned for milestone 2.8.

## Connect over Wi-Fi and Bluetooth

For Wi-Fi, choose **Discover devices** or enter the TV address, then enter the code shown on the TV. For Bluetooth, open **Settings → Bluetooth → Discover devices**. Allow Nearby devices and confirm pairing on both screens. See [Bluetooth setup](#bluetooth-setup) for requirements.

For first-time setup without a physical remote, connect over Wi-Fi in Hero Remote BT first. Open **Settings → Bluetooth → Discover devices**. The pairing screen keeps Wi-Fi navigation available while you select the same TV, compare pairing codes and approve the prompt. Confirm the phone dialog first if it covers the controls. The TV may reject remote key presses in system dialogs.

On launch, Hero Remote restores the last successful connection type. A Bluetooth launch tries the saved Android pairing directly. If that attempt fails and automatic fallback is on, the app tries the Wi-Fi connection saved for that TV. Cancelling the attempt stops the handoff. Without a saved Wi-Fi TV, the app offers manual recovery. Choosing Disconnect suppresses automatic startup until you connect again.

The Wi-Fi and Bluetooth tabs share a Settings page with About and Done. Selecting a tab only changes the displayed options. Choose Connect via Wi-Fi to switch back to the saved TV. Connection results appear in a full-screen view for 1.5 seconds, except when startup restores an already active session. Once the TV activates the remote session, Hero Remote disconnects Bluetooth and keeps your fallback setting. If the connection fails, Bluetooth stays active. With no saved Wi-Fi TV, the switch opens discovery. The switch leaves the phone’s Bluetooth radio and saved pairings alone.

The startup splash lasts 1.5 seconds including the fade. Connection results have a separate progress bar that fills from left to right.

Add **Hero Remote** to your Android home screen from the widget picker. Connect to a TV in the app to activate the widget. Tap the disconnected widget to open Hero Remote again.

**Automatic fallback** defaults to On for new TVs. Updates preserve existing Off settings. Link both methods to the same TV to switch between Wi-Fi and Bluetooth if the active connection fails. Set it to Off in Settings to stop automatic switching for that TV. While the app is open, a Wi-Fi session for the linked host tries the saved paired device immediately when Wi-Fi is disabled, or after about three seconds of detected connection trouble. Bluetooth connection time is additional. Wi-Fi retries continue until the TV authenticates and activates the controls. Manual Bluetooth sessions stay on Bluetooth. Disconnect stops retries. If the TV address changes, reconnect via Wi-Fi and select the corresponding Bluetooth device again to update the link.

### Connection & battery

In Settings, select Performance, Balanced or Battery saver. Balanced is the default. Tap Refresh to update the connection snapshot. Send time measures the work on the phone. Tap a main-screen warning to dismiss it without moving the controls.

### Smart keyboard (2.5)

Select a text field on your TV. Tap the keyboard icon beside YouTube to open your phone keyboard. Hold the icon for half a second and release for numbers. Tap the arrows icon to return. Swap the default in Settings → Personalization → Third shortcut.

**Compose** keeps the draft on your phone until Send. **Instant** sends edits while you type, including pasted text. Choose the mode before typing. The app remembers your mode and clears the draft on dismissal, a TV change or leaving the app. Paste reads plain text only on request. Use your keyboard’s microphone for dictation if supported. Delete and Enter operate on the TV. Tap Done or outside the panel, or swipe down on the header to close. Stop cancels any remaining keystrokes.

Wi-Fi Compose uses Android TV text insertion when available. If an app ignores it, check the field before retrying with Send key by key. Instant and key-by-key Wi-Fi input support lowercase English, digits and basic punctuation. Bluetooth supports printable US keyboard characters in both modes. For matching symbols choose a US physical keyboard layout on TV. Use up to 512 characters. Hero Remote cannot verify the TV field or its contents. Avoid sensitive text. The phone keyboard may apply its own privacy settings.

### Multi-TV management (2.0)

Tap the TV name or Settings → My TVs. Add a Wi-Fi TV through discovery or add a separate Bluetooth TV. To pair Bluetooth for the same Wi-Fi TV, connect over Wi-Fi first and use Settings → Bluetooth → Discover devices. Choose the matching stick. A saved Bluetooth device stays with its original profile.

Tap a saved TV to switch, or its gear to rename it and select which connection to try first. Favorites, touchpad sensitivity and fallback are per TV. Switching stops the current sleep timer. Disconnect before forgetting the active TV. Forgetting removes local Wi-Fi pairing and shortcuts but keeps Android Bluetooth bonds. Changed Wi-Fi addresses may require pairing again.

### Sleep timer (2.3)

Hold Power or open Settings → Sleep timer while connected. Pick a preset or enter 1–720 minutes, then tap Start timer. Tap the countdown to replace or cancel it. A regular Power tap still toggles power.

The native timer uses a temporary connected-device foreground service, Android alarms and a short wake lock only during dispatch. Leave the app running and connected. Locking the phone is supported, but Android power management can delay delivery. A change of connection, closing the app task or losing the process cancels the timer. Expiry more than five minutes late is discarded. The timer sends Android Sleep (223) over Wi-Fi or HID Consumer Sleep (0x32) over Bluetooth, never a power toggle. Firmware can ignore the request. This controls the stick. The TV panel's response depends on HDMI-CEC. Wake from standby depends on the stick retaining a usable connection.

### Personalization (2.2)

Open Settings → Personalization to follow the system appearance or choose Dark or Light. Pick Ember, Mint, Ocean, Iris or Rose. Haptic feedback can be Off, Light, Auto (original, per action) or Strong, subject to phone settings. Under Button layout, use the arrows to move the five control rows. Changes save on this phone. Restore defaults only resets these choices. The startup branding and home-screen widget keep their original look.

### Advanced voice (2.4)

Tap the microphone to speak, or hold it for options and the command guide. The remembered Android speech dialog works for these commands. Try “move right twice then select”, “volume down by three”, “channel 105”, “open apps” or “open Netflix” with a unique saved shortcut. Voice control sends relative button presses, including digits for channels. Play/pause and mute are toggles. Use up to four linked commands, ten repeats per step and twelve presses total. Cancel stops pending presses. Power is excluded.

“Find ocean waves on YouTube” sends a Wi-Fi search. Over Bluetooth, focus the empty YouTube search box, hold the YouTube icon, say the title and press OK.

### Smart app launcher (1.9)

The Apps button is deferred. Say “Open apps”, choose Add app, enter a name and start from Home. Use the on-screen arrows and OK to reach the app on the TV, including through folders. Save only after the app opens. Tap a saved tile to replay, or hold it to rename, reorder, retime, retrain or remove it.

Shortcuts are stored locally on this phone and shared across Wi-Fi and Bluetooth. The remote records navigation steps. It cannot read installed apps or verify the TV's focus. Use a stable Home layout and start with no popups. Stop if focus is wrong. Teach again after a layout change. Enable extra time for slow menus. Switching sessions or hiding the app stops playback.

### Touchpad (1.8)

Hold OK for half a second to enter touchpad mode. Tap the arrows icon to return. Your choice and the sensitivity in Settings are saved. The numeric keypad temporarily replaces either mode.

Swipe to navigate. Hold at the end of a long swipe to repeat. To seek, hold still until the seek prompt appears, then slide left or right and release to stop. Tap the question mark on the touchpad for the gesture guide. A light trail follows your finger and a single haptic pulse marks each completed gesture on supported phones. Tap to select, double-tap for play/pause, and tap with two fingers for Back.

### Physical TV volume (1.7)

While Hero Remote is in the foreground and connected, press the phone’s volume buttons to change TV volume over Wi-Fi or Bluetooth. Hold to repeat. When disconnected or outside Hero Remote the phone handles its own volume.

### Navigation and playback

Tap an arrow to navigate. Hold Left or Right for 250 ms to rewind or fast-forward until release. Hold Up or Down to repeat navigation. A held arrow pulses every 120 ms when Android touch feedback is enabled. Holds stop after 30 seconds. Playback speed depends on the TV app. Previous and Next skip normally.

The YouTube icon between Power and the keyboard uses Android TV app links over Wi-Fi. Bluetooth keyboard mode supports navigation from Home. Hardware testing is still required.


### Bluetooth setup

Debug builds install as **Hero Remote BT** alongside the stable app. Use **Connect via Bluetooth** on the connection screen or the **Bluetooth** tab in Settings. Android 9+ and a phone with the Bluetooth HID Device profile are required. The TV must accept Bluetooth keyboards. The existing 25 controls send Bluetooth keyboard and consumer commands. Support varies by TV and app. Pair each transport separately before using automatic fallback.

1. Allow Nearby devices on Android 12+ or location on Android 9–11. The phone starts scanning. The TV must be discoverable for first pairing. Some TVs only scan for accessories and will not appear.
2. Select your TV under **Nearby** or **Paired**. Confirm any matching Android pairing prompts. Hero Remote returns to the original controls once connected.
3. After the first successful Bluetooth connection in this build, **Reconnect via Bluetooth** contacts the last TV directly. This works during Wi-Fi startup too. The address stays in local app storage. Reconnection requires an existing Android Bluetooth bond and never initiates pairing or a scan. Use **Connect via Bluetooth** to pick another device.
4. Check arrows and OK, turn off only the phone's Wi-Fi, then test again. Keep the Bluetooth session open. Switch the TV network using its on-screen keyboard and test navigation again.
5. Use **Settings → Disconnect** to stop Bluetooth. Use discovery again if the TV's IP changed.

The app lists Classic Bluetooth devices locally. It does not advertise the phone.

<details>
<summary>Stable 1.0.0 screenshots</summary>


| Graphite splash | Remote controls | Numeric keypad |
| :---: | :---: | :---: |
| [<img src="assets/screenshots/01-splash.png" width="224" alt="Graphite Edition launch screen with the Hero Remote logo">](assets/screenshots/01-splash.png) | [<img src="assets/screenshots/02-remote.png" width="224" alt="Connected remote with direction pad, volume, and playback controls">](assets/screenshots/02-remote.png) | [<img src="assets/screenshots/03-keypad.png" width="224" alt="Remote with the numeric keypad open">](assets/screenshots/03-keypad.png) |

| Device discovery | Connection options | Settings |
| :---: | :---: | :---: |
| [<img src="assets/screenshots/04-discovery.png" width="224" alt="Wi-Fi discovery with a Mi TV Stick in the device list">](assets/screenshots/04-discovery.png) | [<img src="assets/screenshots/05-connection.png" width="224" alt="Connection screen with discovery, manual IP entry, and retry options">](assets/screenshots/05-connection.png) | [<img src="assets/screenshots/06-settings.png" width="224" alt="Settings showing version 1.0.0 and device connection options">](assets/screenshots/06-settings.png) |

</details>

## Compatibility

| Device or environment | Requirements and validation |
| --- | --- |
| Android phone | Android 7.0 or later (API 24+) with a WebView provider based on Chromium 88 or later. Use the latest provider available for your phone. Physical testing covers a limited set of devices. |
| TV or streaming device | Android TV or Google TV with a working Android TV Remote Service that supports Remote v2. Pairing and remote commands were exercised on a Mi TV Stick during development. |
| Bluetooth | Android 9+ with HID Device support and a TV that accepts Bluetooth keyboards. First pairing requires TV confirmation. |
| Local network | Keep the phone and TV on the same home network. Discovery requires Wi-Fi on the phone and multicast DNS reachability. Manual entry can work when multicast is filtered if the TV remains reachable. |

There is one active TV session at a time. Power, volume, media, and number keys depend on the TV, its HDMI setup, and the active app. A sleeping TV may take its remote service offline and require the physical remote to wake it. A TV whose IP address changes may need to be paired again. The browser preview supports UI development. TV control requires the Android app. Infrared, Bluetooth, voice control, widgets, and iOS are outside V1.0.

## Install and connect the stable edition

1. Download `hero-remote-v1.0.0.apk` from the [1.0.0 release assets](https://github.com/BjjHero/hero-remote/releases/tag/v1.0.0). Open the APK on your phone and follow Android's prompts. If prompted, allow this installation from the app that opened the file. You can also install from a computer with USB debugging enabled and authorized.
2. Wake your TV. Open the app, choose **Discover devices**, and select your TV. If discovery returns nothing, enter the TV's IP address manually. The manual screen can test both service ports.
3. Enter the six-character code shown by the TV when prompted. Wait for the app to confirm the connection before using the remote.
4. Use **Disconnect** in Settings to stop automatic reconnection. **Retry last device** resumes connection using saved pairing when available.

Use **Cancel pairing** if the TV stops responding while requesting or submitting a code. If the app reports that the TV identity changed, verify the TV and address before pairing again.

To verify the download and install with ADB, save the APK and its `.sha256` file in the same directory and run these commands from that directory.

```sh
sha256sum --check hero-remote-v1.0.0.apk.sha256
adb install -r hero-remote-v1.0.0.apk
```

Proceed with installation when the checksum reports `OK`. An existing debug build with a different signer must be removed before installing the production APK on the same phone. Uninstalling clears the app's saved pairing.

## Build and test

Use Node.js 22 LTS (22.12 or newer within the 22.x line), npm, JDK 21, and Android SDK Platform 36, Build Tools 36.0.0, and Platform Tools. Set `JAVA_HOME` and `ANDROID_HOME` for your installation, add Platform Tools to your `PATH`, and accept the Android SDK licenses. The first build needs access to the npm, Gradle, Google Maven, Maven Central, and Google R8 repositories. Android Studio can supply the JDK and SDK. The commands below work in a POSIX shell. On Windows, use `gradlew.bat` for the commands inside `android`. [Capacitor 8 Android setup](https://capacitorjs.com/docs/v8/android)

Run these commands from the repository root.

```sh
npm ci
npm test
npm run build
npm run android:sync
(cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
adb devices
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

`npm run build` type-checks and bundles the web UI. Capacitor sync copies the bundle and generates Android plugin files. The Gradle command runs the native JVM tests and builds the debug APK. Use `npm run dev` for UI work in a browser. See the [release guide](docs/RELEASE.md) for device tests, signing, and verification.

## Project documentation

- [Architecture, protocol, and privacy](docs/ARCHITECTURE.md)
- [Security reporting](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Roadmap](docs/ROADMAP.md)
- [MIT license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md)

Designed and engineered by BjjHero.

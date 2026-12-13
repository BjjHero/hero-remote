# Hero Remote · Graphite Edition

**Your TV. Your control.**

Hero Remote is an independent, unofficial Android TV remote for Android phones. It connects directly to your TV over your local network and is unaffiliated with Xiaomi or Google.

**No ads. No accounts. No servers.**

Graphite Edition includes automatic TV discovery, manual IP entry, on-screen code pairing, saved pairing, and automatic reconnection. Its 25 controls cover navigation, power, volume, media playback, and numbers. The phone uses Android's touch feedback settings for haptics.

[Download Hero Remote 1.0.0](https://github.com/BjjHero/hero-remote/releases/tag/v1.0.0) · [BjjHero portfolio](https://bjjhero.dev)

## Screenshots

| Graphite splash | Remote controls | Numeric keypad |
| :---: | :---: | :---: |
| [<img src="assets/screenshots/01-splash.png" width="224" alt="Graphite Edition launch screen with the Hero Remote logo">](assets/screenshots/01-splash.png) | [<img src="assets/screenshots/02-remote.png" width="224" alt="Connected remote with direction pad, volume, and playback controls">](assets/screenshots/02-remote.png) | [<img src="assets/screenshots/03-keypad.png" width="224" alt="Remote with the numeric keypad open">](assets/screenshots/03-keypad.png) |

| Device discovery | Connection options | Settings |
| :---: | :---: | :---: |
| [<img src="assets/screenshots/04-discovery.png" width="224" alt="Wi-Fi discovery with a Mi TV Stick in the device list">](assets/screenshots/04-discovery.png) | [<img src="assets/screenshots/05-connection.png" width="224" alt="Connection screen with discovery, manual IP entry, and retry options">](assets/screenshots/05-connection.png) | [<img src="assets/screenshots/06-settings.png" width="224" alt="Settings showing version 1.0.0 and device connection options">](assets/screenshots/06-settings.png) |

## Compatibility

| Device or environment | Requirements and validation |
| --- | --- |
| Android phone | Android 7.0 or later (API 24+) with a WebView provider based on Chromium 88 or later. Use the latest provider available for your phone. Physical testing covers a limited set of devices. |
| TV or streaming device | Android TV or Google TV with a working Android TV Remote Service that supports Remote v2. Pairing and remote commands were exercised on a Mi TV Stick during development. |
| Local network | Keep the phone and TV on the same home network. Discovery requires Wi-Fi on the phone and multicast DNS reachability. Manual entry can work when multicast is filtered if the TV remains reachable. |

There is one active TV session at a time. Power, volume, media, and number keys depend on the TV, its HDMI setup, and the active app. A sleeping TV may take its remote service offline and require the physical remote to wake it. A TV whose IP address changes may need to be paired again. The browser preview supports UI development. TV control requires the Android app. Infrared, Bluetooth, voice control, widgets, and iOS are outside V1.0.

## Install and connect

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

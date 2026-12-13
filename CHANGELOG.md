# Changelog

## 1.0.0 · Graphite Edition

- Documented the public Hero Remote identity, build and release process, privacy and security model, and device compatibility.
- Branded the app as Hero Remote, added the project MIT license, and reviewed its third-party notices.
- Added the BjjHero developer signature and website to the splash screen and About. The About link opens in the Android browser.
- Added cancellable PIN exchanges with network deadlines, hardened WebView and backup policy, and restricted native diagnostics to debug builds.
- Added release lint, packaged browser smoke tests, and an Android activity-launch instrumentation test.
- Fixed a startup failure for supported WebViews. Hero Remote requires a WebView provider based on Chromium 88 or later.
- Verified the production APK signature and checksum. The maintainer confirmed installation and operation on physical hardware.

## 1.0.0-rc.1 · Graphite Edition

- Added 25 remote controls, on-screen code pairing, saved pairing, and automatic reconnection.
- Added live local-network discovery, manual IP entry and connection testing, and dedicated pairing, connection, and settings screens.
- Added the Graphite dark interface, native haptics, press feedback, launcher artwork, and branded startup.
- The RC recorded 3 passing TypeScript tests, 30 passing JVM tests, responsive UI smoke tests with a mocked native bridge, and a verified debug APK signature.

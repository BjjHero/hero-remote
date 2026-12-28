# Hero Remote session handoff

**Resume at [2.8.1 · Monitoring and pilot](https://github.com/BjjHero/hero-remote/issues/1).** The four testing tasks are registered. No 2.8 implementation or 72-hour hardware run has started. The most recent work was release verification and documentation.

## Where to resume

- [Repository](https://github.com/BjjHero/hero-remote) · [README](README.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md)
- In the original Windows workspace, open the **hero-remote** subdirectory. At handoff, `codex/bluetooth-remote` and `origin/main` both pointed to `9111a39`. Local `main` still pointed to the older `c872db0`. Check the live refs and working tree before changing branches.
- [2.7.5 pre-release](https://github.com/BjjHero/hero-remote/releases/tag/v2.7.5) at `1b782aa` · [Download APK](https://github.com/BjjHero/hero-remote/releases/download/v2.7.5/Hero-Remote-2.7.5.apk) · [Stable 1.0.0](https://github.com/BjjHero/hero-remote/releases/tag/v1.0.0)
- The user chose to keep **1.0.0** as Latest stable. **Hero Remote BT 2.7.5** is debug-signed, package `com.miremote.app.bluetoothpreview`, Android version name `1.0.0-remote-2.7.5`. Use the matching signing key to update in place. See [release fingerprints](docs/RELEASE.md#verify-hero-remote-bt-275).
- The [portfolio](https://bjjhero.dev/projects/hero-remote.html) is live. Its homepage card, case study, six screenshots and download link were verified. No pending publication or deployment.

## What works and what to watch

The current build includes Wi-Fi and Bluetooth, per-TV profiles, two-way fallback, command warnings, a home-screen widget, phone volume keys, touchpad, keyboard and numeric keypad, voice commands, learned app shortcuts, personalization, sleep timer and three power modes. See the [feature guide](README.md) for gestures and limitations.

The user reported successful Bluetooth reconnect on the Mi TV Stick after 2.7.3 restored a direct connection request for paired TVs. Preserve that path when adding monitoring. Version 2.7.4 moved remote errors into tap-to-dismiss dialogs. Version 2.7.5 stopped manual Wi-Fi switches from disabling fallback and kept existing Off preferences.

The [latest documentation CI](https://github.com/BjjHero/hero-remote/actions/runs/52193525142) passed. For the 2.7.5 release, 62 Android unit tests, 8 TypeScript tests and 67 packaged browser tests passed locally. The optional real Chromium 88 engine test was skipped. The public APK was downloaded anonymously and matched its checksum and signing certificate. Extended battery, recovery and hardware coverage remain pending.

## Next development session

1. Read [issue 1](https://github.com/BjjHero/hero-remote/issues/1) and the [hardware plan](docs/RELIABILITY-2.7.md). Start with a developer-only monitoring mode. The proposed entry is seven taps on the app version in Settings. Keep it out of production builds and off the main remote.
2. Inspect `RemotePlugin.diagnostics`, `publishConnection`, `sendKey` and `SessionStats` in `PowerMode.kt`. Current diagnostics are a snapshot. Retry counters reset on connection and send time measures phone-side work. Record transitions before counters reset. Avoid continuous polling or wake locks that distort battery measurements.
3. Add start, stop and status for 15 minutes, 2 hours, 8 hours and 72 hours. Record elapsed time, log gaps, foreground and screen state, transport, failures, retries, memory, charge and temperature when available. Use local storage with bounded retention and exclude identifying data and command contents.
4. Test monitoring and cancellation with simulated inputs first. Deliver a separate test APK when requested. Confirm a physical phone and the intended stick before the supervised 15-minute pilot. The last device inventory showed an emulator only. Keep a backup way to control the TV. Review pilot results before longer runs.

| Remaining [2.8 issues](https://github.com/BjjHero/hero-remote/milestone/1) | Planned work |
| --- | --- |
| [2.8.2](https://github.com/BjjHero/hero-remote/issues/2) | Matched 24-hour Wi-Fi and 24-hour Bluetooth workloads |
| [2.8.3](https://github.com/BjjHero/hero-remote/issues/3) | Final 24 hours of recovery, outage and fallback testing |
| [2.8.4](https://github.com/BjjHero/hero-remote/issues/4) | Unplugged battery comparisons and HTML/CSV reports |

Use USB debugging on the phone for controlled stability checks. Exclude charging and unobserved periods from battery comparisons. Confirm a sample of TV responses visually. Stop on a wrong-TV action. Automatic installed-app discovery, TV-side ADB integration and iOS are deferred.

## Original Windows setup

The local sibling directory `../bt-build-tools` contains a JDK, SDK, Gradle cache and optional helpers. These are machine-local. On a fresh clone follow [AGENTS.md](AGENTS.md). With the original tools present, configure the current PowerShell session from the repo root before building.

```powershell
$env:JAVA_HOME = (Resolve-Path '../bt-build-tools/jdk-21.0.13.1+2').Path
$env:ANDROID_HOME = (Resolve-Path '../bt-build-tools/sdk').Path
$env:GRADLE_USER_HOME = (Resolve-Path '../bt-build-tools/gradle').Path
$env:Path += ";$env:ANDROID_HOME\platform-tools;C:\Program Files\Git\usr\bin"
```

The local Gradle build used `-I ../../bt-build-tools/use36.gradle` from the `android` directory. From the repository root, `npx playwright test --config ../bt-build-tools/play.mjs` uses installed Chrome. The debug APK output is `android/app/build/outputs/apk/debug/app-debug.apk`. The published reference copy is `../Hero-Remote-2.7.5.apk`.

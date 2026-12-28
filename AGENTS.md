# Working on Hero Remote

Read [HANDOFF.md](HANDOFF.md) for the current checkpoint and [docs/ROADMAP.md](docs/ROADMAP.md) for planned work. Run `git status -sb` and `git log -3 --oneline --decorate` before editing. Preserve existing work and verify the branch before switching. Treat the handoff as context. The user's current request determines what to implement.

## Project map

| Area | Start here |
| --- | --- |
| Main remote, settings and feedback | [src/main.ts](src/main.ts), [src/screens.ts](src/screens.ts), [styles](src/styles/main.css) |
| TV profiles, connection snapshot and bridge | [src/tvs.ts](src/tvs.ts), [src/diagnostics.ts](src/diagnostics.ts), [src/services/remote.ts](src/services/remote.ts) |
| Android app | [Native source](android/app/src/main/java/com/miremote/app/) including KeyboardActivity, KeyboardService, BluetoothFallback and VoicePlugin |
| Session and recovery | [RemotePlugin.kt](android/app/src/main/java/com/miremote/app/remote/RemotePlugin.kt), TvLinks, RemoteConnectionLifecycle, FallbackPolicy and PowerMode in the same folder |
| Tests | [Web and packaged tests](tests/), [Android unit tests](android/app/src/test/), [instrumentation](android/app/src/androidTest/) |

## Behavior to preserve

- Keep the main remote uncluttered. Put configuration in Settings. Main-screen command warnings use the dismissible modal. Preserve the 1.5-second splash and gesture shortcuts.
- Keep Wi-Fi and Bluetooth controls consistent where the TV supports them. Direct YouTube launch needs Wi-Fi. Bluetooth search needs focus in the TV search field.
- Keep first-time pairing separate from saved-TV reconnect. For a bonded TV, both manual and automatic reconnect use `KeyboardService.connectSaved`. A previous state check could leave the phone waiting for a connection. Keep Android's pairing confirmation and Wi-Fi navigation during setup.
- Respect each TV's preferred or last-used transport. Automatic fallback defaults to On for new TVs, preserves saved Off choices and survives a manual Wi-Fi switch. Explicit disconnect stops retries. Never replay commands across sessions or send them to another TV.
- Use the native state worker for connection changes. Keep slow I/O off it. Keep pairing material, device addresses, voice transcripts and typed text out of logs and public artifacts.

## Verification

Use the [build instructions](README.md#build-and-test) and [CI workflow](.github/workflows/ci.yml). Run checks appropriate to the change. On a fresh checkout install dependencies with `npm ci`. Use Node 22 LTS, JDK 21, Android SDK 36 and Build Tools 36.0.0.

From the repository root on Windows PowerShell, with Java and the Android SDK configured, run the following for an APK change. Stop if any command fails.

```powershell
npm test
npm run build
npm run android:sync
Push-Location android
try {
    .\gradlew.bat :app:testDebugUnitTest :app:assembleDebug
} finally {
    Pop-Location
}
npm run test:packaged-web
git diff --check
```

Packaged tests need Playwright Chromium and `unzip` on PATH. They read the built APK by default. Set `MI_REMOTE_TEST_APK` only when intentionally testing another file. Report skipped checks and distinguish simulated results from physical TV behavior.

## Delivery and continuity

- For a requested test APK, use a new versioned filename, check the package and certificate against [docs/RELEASE.md](docs/RELEASE.md), and preserve previous APKs. Never commit keys, passwords, build outputs or hardware logs.
- The debug BT package and production Wi-Fi package install separately. Keep their signing and release channels separate. Publish or deploy only when requested. The portfolio is a separate project.
- At the end of significant work, update [HANDOFF.md](HANDOFF.md) with the actual changes, checks, unresolved issues and next step. Keep long-lived project conventions here and session-specific facts there.

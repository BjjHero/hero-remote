# Hero Remote release guide

## Verify Hero Remote BT 2.7.5

[Download the pre-release](https://github.com/BjjHero/hero-remote/releases/tag/v2.7.5) and its checksum. This debug-signed APK uses a separate application ID from the production app. Existing Hero Remote BT users with the same signing certificate can update in place. Android displays the build version below.

| APK property | Expected value |
| --- | --- |
| Label | Hero Remote BT |
| Application ID | `com.miremote.app.bluetoothpreview` |
| Version | `1.0.0-remote-2.7.5` (code `2`) |
| Signing certificate SHA-256 | `80b5e698e3cfef5a77e8cf7d4e565f75e4bda3774208342750cd54429e7c41fa` |
| APK SHA-256 | `cc32727cabf968232041f0f4c39bee0c60951c1fc1773d788d10295189786142` |

```sh
sha256sum --check Hero-Remote-2.7.5.apk.sha256
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs Hero-Remote-2.7.5.apk
```

The accompanying license archive contains the project license, notices and third-party license texts. The [hardware checklist](RELIABILITY-2.7.md) tracks remaining validation.

## Verify Hero Remote 1.0.0

The production-signed Graphite Edition APK was installed and validated on physical hardware. The release assets are `hero-remote-v1.0.0.apk`, `hero-remote-v1.0.0.apk.sha256`, and `hero-remote-v1.0.0-licenses.zip`. [GitHub release](https://github.com/BjjHero/hero-remote/releases/tag/v1.0.0)

| APK property | Expected value |
| --- | --- |
| Label | Hero Remote |
| Application ID | `com.miremote.app` |
| Version | `1.0.0` (code `2`) |
| Signing certificate SHA-256 | `9b85045c293dde7a7794a23ab54a524ac5fa2ded4dc7dfc9ed703a6c0bf3a477` |
| APK SHA-256 | `6cf576b92b975cce242cfdfe133996e13245552e3b04d0c6be3dd500df305a5d` |

From the download directory, verify the file checksum, APK signature, and alignment with Android SDK Build Tools 36.0.0. Compare the printed signer's SHA-256 certificate digest with the table.

```sh
sha256sum --check hero-remote-v1.0.0.apk.sha256
build_tools="$ANDROID_HOME/build-tools/36.0.0"
"$build_tools/apksigner" verify --verbose --print-certs hero-remote-v1.0.0.apk
"$build_tools/zipalign" -c -P 16 4 hero-remote-v1.0.0.apk
```

## Build and sign a future release

1. Use a clean checkout of the approved release commit. Follow the [README build instructions](../README.md#build-and-test), including dependency installation, web build, Capacitor sync, and unit tests. CI also runs release lint, builds the instrumentation APK, and exercises the packaged web UI. Run the activity launch smoke on a physical Android device before signing off on the release.
2. Build the unsigned release APK from the repository root.

   ```sh
   (cd android && ./gradlew :app:assembleRelease)
   ```

3. Keep the production keystore and its passwords outside the repository. Use Android SDK Build Tools 36.0.0 to align the APK before signing, then verify the signed artifact against the expected signing certificate. The commands prompt for credentials when needed.

   The approved production certificate subject is `CN=BjjHero, OU=Software Engineering, O=BjjHero, C=NO` (Norway).

   ```sh
   build_tools="$ANDROID_HOME/build-tools/36.0.0"
   unsigned_apk=android/app/build/outputs/apk/release/app-release-unsigned.apk
   aligned_apk=android/app/build/outputs/apk/release/app-release-aligned.apk
   release_apk=android/app/build/outputs/apk/release/hero-remote-v1.0.0.apk

   "$build_tools/zipalign" -P 16 -f 4 "$unsigned_apk" "$aligned_apk"
   "$build_tools/apksigner" sign --ks /path/to/release-keystore.jks \
     --out "$release_apk" "$aligned_apk"
   "$build_tools/apksigner" verify --verbose --print-certs "$release_apk"
   sha256sum "$release_apk"
   ```

   Record the commit, app version, signing certificate SHA-256 fingerprint, and APK SHA-256. Verify the same artifact you plan to distribute. [Android zipalign](https://developer.android.com/tools/zipalign) · [Android apksigner](https://developer.android.com/tools/apksigner)

## Validate on a phone and TV

Install the exact production-signed APK on a test phone using `adb install path/to/hero-remote-v1.0.0.apk`. Android requires compatible signing certificates for in-place updates. If a debug-signed build is already installed, use a separate test device or uninstall it first if you can discard saved pairing, then pair again. [Android app signing](https://developer.android.com/studio/publish/app-signing)

- Confirm cold and warm startup, launcher and splash artwork, and the version displayed in Settings.
- Verify the BjjHero signature and website on the splash screen. Open **Settings → About** and confirm the website opens in the external browser and the remote is still available when you return.
- Discover an awake TV, cancel a scan, and pair with the TV's displayed code. Verify manual IP entry on the same network. Test invalid code, stalled pairing, and retry.
- Exercise navigation, Power, volume, mute, playback, and digits in TV screens or apps that support them. Verify haptics follow phone settings.
- Relaunch the app, interrupt Wi-Fi, and verify reconnection without an extra PIN or delayed key presses. Test manual disconnect and retry. If a second TV is available, check device switching and saved pairing.
- Record phone and TV models, Android versions, observed command limitations, and pass or fail results. Keep personal identifiers out of the public record.

## Before distribution

- Physically verify pairing cancellation during both the PIN request and proof submission, and complete security sign-off.
- Pass CI and physical validation of the production-signed artifact.
- Resolve the final release runtime dependency graph and compare it with the [third-party notices](../THIRD_PARTY_NOTICES.md). Distribute the project license, third-party notices, and their referenced license texts with the APK as accompanying release materials.
- Review the intended public commit history for private author metadata, device details, and secrets. Ensure the approved release source and documentation appear in the intended public repository.
- Obtain explicit approval before creating the GitHub repository, pushing, or publishing. Publish the physically validated signed APK with its checksum and license archive after CI passes on the tagged source commit.

# Hero Remote architecture

Hero Remote packages a vanilla TypeScript, HTML, and CSS interface in an Android WebView. Capacitor connects that interface to Kotlin and Java on the phone. The phone controls a TV over the local network or through the Android Bluetooth HID Device profile.

```text
TypeScript UI → Capacitor Remote bridge → Kotlin discovery, pairing, and control → Android TV
```

| Layer | Responsibility |
| --- | --- |
| [Web UI](../src/main.ts) | Screen transitions, input, last-device preferences, and remote controls. [Screen templates](../src/screens.ts) and [startup timing](../src/startup.ts) live separately. |
| [Capacitor contract](../src/services/remote.ts) | Typed requests, connection snapshots, discovery updates, and pairing expiry events. The UI drops stale revisions and enables keys only for an authenticated session. |
| [Native remote package](../android/app/src/main/java/com/miremote/app/remote/) | Android NSD, TLS, pairing, message framing, session negotiation, and reconnection. The plugin serializes state changes and runs pairing exchanges, connection attempts, and session reads off the state worker. |
| [Android activity](../android/app/src/main/java/com/miremote/app/MainActivity.java) | Plugin registration and native-to-WebView startup handoff. The native haptics override uses Android touch feedback settings. |

## Local protocol

| Stage | Transport | Behavior |
| --- | --- | --- |
| Discover | mDNS via Android NSD, service `_androidtvremote2._tcp` | A scan runs for up to about 10 seconds and reports additions and removals. Discovery names and addresses identify candidates for selection. Pairing establishes trust. |
| Pair | TCP 6467, TLS and Polo v2 | The app requests a six-character hexadecimal code. The phone derives a proof using the displayed code and the TLS peers' RSA public keys. It saves the TV's public-key pin after the TV acknowledges the proof. |
| Control | TCP 6466, pinned TLS and Android TV Remote v2 | The app offers its Keystore client certificate, verifies the saved TV key, and negotiates features. It enables controls after the TV activates the session, answers keepalives, and sends one short key press per accepted action. |

Both TCP stages use length-delimited Protobuf frames. The native codec implements the fields needed by this app and limits frames to 64 KiB. Commands carry a session ID and increasing press IDs. A failed command is never replayed during reconnection. Retry timing depends on the selected power mode. See the [recovery timings](RELIABILITY-2.7.md). A manual disconnect stops retries and suppresses startup auto-connect until the next successful connection or pairing. Pairing survives a routine restart. See [third-party notices](../THIRD_PARTY_NOTICES.md) for protocol sources.

## Bluetooth and fallback

The Bluetooth service sends keyboard and consumer control reports. Android manages bonding. The app stores linked device addresses in Android preferences. A saved-TV reconnect directly requests the bonded TV. A session change stops outstanding gestures and cancels the sleep timer. The home-screen widget checks the active session before sending keys.

Fallback is a per-TV preference. When enabled, a failed Bluetooth restore can try the same TV over Wi-Fi. Wi-Fi failures can start Bluetooth recovery while the remote is open. Switching to Wi-Fi keeps the preference. See [TV profiles](../src/tvs.ts) and [native links](../android/app/src/main/java/com/miremote/app/remote/TvLinks.kt).

## Security and privacy

- **Voice and text.** Speech recognition uses Android services. The selected provider may send audio online. The keyboard reads plain text from the clipboard on request. Check the active TV field before sending text.
- **Local settings.** TV names, preferred connections, shortcuts and appearance settings persist on the phone.

- **Initial trust.** The user verifies the code on the intended TV. The initial TLS pairing socket accepts an RSA TV certificate before code verification. Control sockets require the matching saved public-key pin. The app uses TLS 1.2 or 1.3 as supported by the platform. A changed TV key requires explicit pairing again.
- **Pairing data.** Android Keystore holds the app's RSA private key. The app saves SHA-256 TV public-key pins in Android's backup-excluded app directory, keyed by TV address. Pairing codes are transient.
- **Device preferences.** WebView local storage holds the last TV address, its name when known, and the auto-connect preference. Android app backup is disabled. The manifest also supplies exclusions for cloud backup and device transfer. Clearing app storage or uninstalling removes the local configuration and requires pairing again. [Android Auto Backup](https://developer.android.com/identity/data/autobackup)
- **Network and diagnostics.** The app has no ads, accounts, analytics, or project-operated servers. Android network permissions let it browse the LAN and connect directly to the TV. Vibration supports local feedback. Capacitor bridge logging is disabled. The native app logs connection stages and error categories only in debug builds. The packaged main WebView page uses a content security policy limited to the local app's scripts, styles, and images, including its hashed startup styles and inline SVG image URL.
- **Developer website.** The splash displays the website as text. Tapping it in About sends the HTTPS link to Android's external browser through Capacitor. The remote works offline.
- **Pairing cancellation.** The state worker owns each attempt and can cancel it while a socket exchange is pending. Pairing requests, proof submission, and writes have deadlines. A cancelled attempt cannot save a pin or start a control session if cancellation reached the state worker before it accepted the result.

For private disclosure, see the [security policy](../SECURITY.md).

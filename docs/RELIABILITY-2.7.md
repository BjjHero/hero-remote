# Hero Remote 2.7.5 · Mi TV Stick test guide

[Milestone 2.8](https://github.com/BjjHero/hero-remote/milestone/1) tracks the planned automation. The hardware run is pending.

Install [Hero Remote BT 2.7.5](https://github.com/BjjHero/hero-remote/releases/download/v2.7.5/Hero-Remote-2.7.5.apk) over a matching BT build or install it alongside the stable Wi-Fi edition. Keep the existing app data. Check the TV name and saved connections in Settings → My TVs before changing networks. Leave the stick powered and keep the phone's Bluetooth enabled.

## First five minutes

1. Connect over Wi-Fi. Confirm that the same stick has already been paired and linked via Bluetooth, and that automatic fallback is on. Keep the app open. Test one arrow and OK.
2. Open Settings → Connection & battery. Check the TV and fallback status. If it says “No Bluetooth link”, link the existing TV through Bluetooth settings before the outage test.
3. Turn off Wi-Fi on the phone. Wait for Bluetooth to connect, then test navigation, volume, and the keyboard. Restore Wi-Fi to the original network. When this is an automatic fallback session, wait for the app to reconnect over Wi-Fi. A manually selected Bluetooth session can stay on Bluetooth.
4. Reopen the panel and tap Refresh. The session clock restarts when a link is established. Retry counts reset on connection. The last interruption covers this app run across TVs. Last key send measures the phone's native send call for a remote button. It excludes the TV's processing and display time.
5. Pick a mode, close and reopen the app, and confirm the choice persists. Disconnect manually and confirm the remote stays disconnected.

| Mode | Wi-Fi failure grace | Wi-Fi retry cap | Wait for Wi-Fi to settle after fallback |
| --- | ---: | ---: | ---: |
| Performance | 1.5 s | 10 s | 5 s |
| Balanced (default) | 3 s | 20 s | 12 s |
| Battery saver | 5 s | 45 s | 30 s |

These are scheduling values. Failure detection, pairing, Android scheduling and authentication add time. A disabled Wi-Fi radio can skip the initial grace period. Battery saver also reduces vibration during held arrows. The app keeps the current link during a sleep timer when Wi-Fi becomes available. Losing the active session cancels the timer to prevent sending a command to another TV.

## 72-hour hardware test · pending

Keep a log of time, phone and stick versions, mode, selected TV, action, connection before and after, recovery seconds, missed or duplicate commands, and battery level. Record charging periods separately. Use Balanced first.

| Hours | Exercise | Check |
| --- | --- | --- |
| 0–24 | Wi-Fi, including idle periods, phone sleep, background and reopen, and repeated launches | Test 20 single taps, holds, touchpad, YouTube, voice, keyboard, phone volume and home widget. Check that releasing a hold stops input. |
| 24–48 | Repeat on manually selected Bluetooth with Wi-Fi off | Check remembered transport on reopen. With a backup way to control the stick available, interrupt Bluetooth and restore it. Check recovery or a useful reconnect message. |
| 48–72 | Alternate both transports. Repeat five drop and restore cycles per mode. Include a short outage, changing networks, and losing Wi-Fi while typing | Confirm no duplicate keys, commands sent to another TV, repeated switching on a weak signal, or reconnect after manual disconnect. Test fallback off separately. |

On each transport, set and cancel a sleep timer, then run a short timer through expiry with the phone screen off. Restore Wi-Fi during a Bluetooth fallback timer. Check for one sleep command. Test permission denial only with a backup control method available. Restore permission and reconnect. Record any crash, freeze, unexpected disconnect or growing memory use. Stop and investigate any wrong-TV action before release.

## Comparing with 2.5

Use the same devices, TV app, network, screen brightness, charge range and foreground time. Compare ten launches, ten recoveries and matched one-hour idle and active periods per link. Use a camera to time button-to-TV response, Android battery usage for energy, and the Android Studio memory profiler for growth across repeated cycles. Compare medians and worst cases. Repeat noisy measurements.

In a local Chrome test with the Android bridge reporting an already-connected Wi-Fi session, three alternating launches of each APK took 3812/3314/3337 ms for 2.5 and 1811/1797/1791 ms for 2.7. The median time from page navigation to visible remote with the startup overlay removed went from 3337 to 1797 ms. This checks the removal of the extra result screen only. Physical startup, command latency, stability and battery savings remain unmeasured.

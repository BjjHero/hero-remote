# Hero Remote roadmap

| Milestone | Status |
| --- | --- |
| 1.0.0 · Graphite Edition | Stable Wi-Fi release |
| 2.7.5 · Hero Remote BT | Android pre-release with Bluetooth, automatic fallback, voice, keyboard, touchpad, widget, saved TVs and sleep timer |
| [2.8 · Hardware validation](https://github.com/BjjHero/hero-remote/milestone/1) | Test the [72-hour recovery and battery plan](RELIABILITY-2.7.md) on real phones and TV sticks. Check pairing cancellation and the behavior of each saved TV. |
| Production release | Complete device testing and signing checks in the [release guide](RELEASE.md). |
| Installed TV apps | Automatic app discovery remains deferred. Current shortcuts replay user-taught steps. |
| iOS | Deferred. |

## [2.8 · Stability and battery testing](https://github.com/BjjHero/hero-remote/milestone/1)

**Planned.** The 2.7.5 APK has connection diagnostics. It does not run the automated tests below. Start with a supervised 15-minute pilot on a paired phone and Mi TV Stick. Review the log before scheduling longer sessions.

| Work item | Deliverable |
| --- | --- |
| [2.8.1 · Monitoring and pilot](https://github.com/BjjHero/hero-remote/issues/1) | Developer-only controls for 15-minute, 2-hour, 8-hour and 72-hour runs. Capture interruptions, retries, memory, battery, temperature, charging and screen state. |
| [2.8.2 · Command testing](https://github.com/BjjHero/hero-remote/issues/2) | Repeat the same navigation, idle and resume workload for 24 hours on Wi-Fi, then 24 hours on Bluetooth with Wi-Fi off. |
| [2.8.3 · Recovery](https://github.com/BjjHero/hero-remote/issues/3) | Spend the last 24 hours on interruptions. Exercise both directions, five cycles per power mode, opting out and manual disconnect. |
| [2.8.4 · Battery analysis and reports](https://github.com/BjjHero/hero-remote/issues/4) | Compare matched unplugged sessions with an app-closed baseline. Export HTML and CSV with coverage gaps, recovery times, battery drain and failures. |

Use Windows and USB debugging on the test phone for controlled interruptions. No TV-side software is planned for this milestone. Keep a backup remote available. Stop if any command targets the wrong TV. Keep logs on the phone and exclude addresses, speech, typed text and pairing codes.

### Proposed pilot targets

Aim for zero crashes, freezes and wrong-TV actions, ≥99.5% successful phone dispatch, ≥98% completed fallback cycles and median recovery under ten seconds. Report the sample size and failures for each mode. A successful send does not confirm an action on the TV. Verify a sample visually. Track memory growth over repeated cycles.

Exclude charging and unobserved periods from drain rates. Report whole-phone charge loss separately from per-app estimates. See the [hardware test guide](RELIABILITY-2.7.md) for the manual checks and comparison conditions.

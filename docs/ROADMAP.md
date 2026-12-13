# Hero Remote roadmap

| Version | Scope |
| --- | --- |
| 1.0 · Graphite Edition | Feature-frozen Android release with local TV discovery, pairing, and remote controls. |
| 1.1 | Quick controls in a lock-screen notification. |
| 1.2 | Interactive home-screen remote widget. |
| 1.3 | Investigate native lock-screen widgets. |
| 1.4 | Privacy-first voice controls. |
| 1.5 | Investigate Bluetooth remote compatibility. |
| 2.0 | Investigate iOS compatibility. |

Splash screen refinements are deferred beyond 1.0. Develop future features on separate branches after preserving a stable release checkpoint.

## Voice control design goals

Use push-to-talk with explicit microphone permission. Prefer offline speech recognition and map spoken commands to the existing remote commands. Investigate Android TV voice search separately. The design excludes continuous listening, retention of audio recordings, and mandatory cloud services. Include Honor 8X and Honor 400 Lite devices in compatibility testing when available.

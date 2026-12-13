# Hero Remote third-party notices

Hero Remote's original source, documentation, and Graphite artwork are available under the [MIT license](LICENSE). Upstream components retain their own licenses and notices. The project credit and original artwork are attributed to BjjHero.

## Distributed components

| Component | Where it applies | License and notice |
| --- | --- | --- |
| Capacitor Android and Core 8.7.1 | Native host, WebView bridge, and bundled web runtime. The Android project also retains adapted Capacitor CLI template files. | [MIT · Drifty Co.](docs/licenses/Capacitor-MIT.txt) |
| Capacitor Haptics 8.0.2 | Native and web plugin code. Hero Remote supplies an Android touch-feedback override. | [MIT · Ionic](docs/licenses/Capacitor-Haptics-MIT.txt) |
| tslib 2.9.1 | Runtime dependency of Capacitor Core in the npm lockfile. | [0BSD · Microsoft Corporation](docs/licenses/tslib-0BSD.txt) |
| AndroidX libraries | Android app compatibility, UI, lifecycle, splash screen, and WebView integration, including transitives resolved by Gradle. The direct versions include AppCompat 1.7.1, CoordinatorLayout 1.3.0, and Core SplashScreen 1.2.0. | [Apache-2.0 · Android Open Source Project](docs/licenses/Apache-2.0.txt) |
| Apache Cordova Android framework 14.0.1 | Native transitive dependency of Capacitor Android. | [Apache-2.0](docs/licenses/Apache-2.0.txt) and [Apache Cordova NOTICE](docs/licenses/Apache-Cordova-NOTICE.txt) |
| Kotlin standard library 2.4.21, kotlinx.coroutines 1.8.1, and JetBrains annotations 23.0.0 | Native runtime artifacts resolved by Gradle. | [Apache-2.0 · JetBrains and contributors](docs/licenses/Apache-2.0.txt) |
| Guava ListenableFuture 1.0 and JSpecify 1.0.0 | Transitive AndroidX dependencies. | [Apache-2.0](docs/licenses/Apache-2.0.txt) · [Google Guava](https://github.com/google/guava/blob/v27.0/guava/src/com/google/common/util/concurrent/ListenableFuture.java) · [JSpecify](https://github.com/jspecify/jspecify/blob/v1.0.0/LICENSE) |

The [npm lockfile](package-lock.json) records package versions and integrity hashes, including development and test tooling. TypeScript, Vite, Vitest, Playwright, and the Capacitor CLI are build or test tools. The APK includes the generated web bundle and runtime dependencies. This inventory was checked against the integrated lockfile and Gradle `releaseRuntimeClasspath`. Keep the applicable license texts and notices with the distribution.

The repository also carries the Gradle Wrapper 8.14.9 under [Apache-2.0](docs/licenses/Apache-2.0.txt). The Android Gradle Plugin, D8/R8, and the Kotlin Gradle plugin run during the build. They are outside the app's release runtime classpath.

## Protocol references

Hero Remote implements the required message layouts and field numbers in Kotlin. The reference applications, schemas, and generated bindings are not bundled.

- [tronikos/androidtvremote2](https://github.com/tronikos/androidtvremote2) documents the Polo and Remote v2 message layouts and provides interoperability references. Its implementation is [Apache-2.0](https://github.com/tronikos/androidtvremote2/blob/main/LICENSE).
- The Polo reference schema traces back to [AOSP's Google TV Pairing Protocol](https://android.googlesource.com/platform/external/google-tv-pairing-protocol/+/7c99785/), © 2009 Google Inc., Apache-2.0. The Remote v2 schema and Polo envelope also reference [louis49/androidtv-remote](https://github.com/louis49/androidtv-remote), © 2021 louis49, [MIT](https://github.com/louis49/androidtv-remote/blob/main/LICENSE).
- [Libremote's protocol notes](https://github.com/sonalder-darlene/libremote-android-tv/blob/main/PROTOCOL.md) served as an interoperability reference. Hero Remote does not include source or assets from that GPL-3.0 project.

## Artwork provenance

The [Graphite remote mark](src/brand.svg) and [control icons](src/remote-icons.ts) are project artwork. The adaptive icon, themed icon, splash vector, and legacy launcher PNGs derive from that mark. The stock Capacitor launcher and splash images were replaced. The remaining Android template code is credited above. The app uses system fonts.

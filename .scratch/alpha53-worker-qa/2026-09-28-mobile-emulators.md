# Alpha.53 mobile emulator QA — 2026-09-28

Mobile QA follows the green Desktop Worker candidate. These are isolated builds and emulators; the installed alpha.52 Desktop app and real phones were not changed. No package was added.

## iOS

- The paired QA app built for arm64 Simulator, passed strict codesign verification, and launched on a fresh iPhone 17 Pro. Its initial failures exposed and led to fixes for source snapshot symlinks/reserved filenames, Tauri's Objective-C++ `main.mm` entry, missing mobile web assets during packaging, and WebKit's receiver-sensitive `clearTimeout` call. Focused tests for each fix passed.
- The final paired attempt reached the native launcher but **did not enroll a phone**. The typed code navigated to a relay landing page (“Open Tend in the app”) rather than the sealed native key origin. The private daemon's recorded device count remained zero. The iPhone was shut down and the private daemon/relay had no leftover endpoints. The nested native provenance records an auxiliary appearance-stimulus cleanup error (incomplete markers), even though top-level endpoint cleanup passed. No iPad paired step ran. Evidence: `/private/tmp/tend-native-paired-alpha53-20260928-e/fixture.json`, its `phone.log` and private XCTest result bundle.
- A separate launcher-only run passed on both iPhone 17 Pro and iPad Pro 11-inch M5. Each fresh simulator rendered the native webview, Pairing code field and Scan button, then reached verified `Shutdown` with no cleanup errors. Evidence: `/private/tmp/tend-native-launcher-alpha53-20260928/provenance.json` and its two XCTest result bundles.

## Android

- The unique debug APK was built offline from the reviewed source and verified by package, signature and embedded QA launcher/origin checks. The final isolated run at `/private/tmp/tend-alpha53-android-native-20260928d/fixture.json` passed on Pixel 7 phone and Pixel Tablet AVDs. Both rendered the native launcher, entered a deliberately invalid code, showed the refusal, and caused one observed 404 each at the private relay lookup door. Four screenshots were inspected.
- The Android QA fixture is integrated through `dbb493991`. Final hardening scopes all XML assertions to the exact QA package and rechecks the owned emulator PID, port, AVD and serial before install, launch, input and UI dumps. The saved phone/tablet XML still passes these stricter predicates; no second AVD run was made after that harness-only hardening. The combined mobile-focused suite passed 86/86, with types and dependency checks green.
- Package uninstall, exact owned AVD shutdown, private data-directory removal and relay/daemon cleanup passed with no skipped cleanup, errors or leftover endpoints. `adb devices` was empty afterward. Android UIAutomator exposed the HTML pairing input as an unlabeled `EditText` despite `aria-label="Pairing code"`; this needs accessibility follow-up.
- **Secure pairing, Home and Settings were not proven on Android.** The emulator's scanner cannot decode without its ML Kit download, and the current Android shell has no supported way to deliver a host-minted sealed invitation. The QA harness does not substitute a relay-served phone-key origin or claim that an invalid-code refusal proves pairing.

## Open decision and release boundary

Brian has been asked whether Tend should accept an exact fingerprint-required `tend://open` handoff for a Mac/Linux-minted home QR, or keep product routes unchanged and defer full emulator pairing to a camera/device run. That decision governs a real security boundary and is not assumed here. The next paired proof must cover successful enrollment, relaunch, Home and Settings on iPhone, iPad, Android phone and Android tablet, plus wrong-fingerprint refusal. The Android pairing field also needs an accessibility-label check. Mobile failures and missing full-pair proofs do not invalidate the already-green Desktop source and packaged gates; they do prevent calling the mobile apps fully release-ready.

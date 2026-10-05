# Tend mobile bootstrap

The mobile app is a webview with a bundled launcher. A new device scans a
complete pairing QR minted by Tend on an installed Mac or Linux computer.
The native shell verifies the pinned home line before its page can create a
phone key. An already-enrolled iPad can receive an exact direct-machine relay
URL from iOS. A machine supplies API data only; the shell serves trusted
bundled app assets and isolates authored views from the phone key.

Architecture: **Tend Mobile → sealed line → owning daemon**, for both the
home and each enrolled machine. The bundled app reads these sources together
through the shared installation view and routes operations to their owners.
The home authorizes devices and publishes the machine catalog; it does not
proxy machine reads. Saved, pinned machine routes keep working while the home
is unavailable. Desktop keeps its existing socket and SSH transports. The
overview is in the root `README.md` ("Tend on a phone") and the detail in
`docs/architecture.md` §10; this file is the build and the shell.

## Native ownership

Desktop and mobile share the crate in `../../native/tend-shell/`. Its `src/connection/`
owns the sealed line and local proxy; `src/desktop/` owns daemon supervision,
windows and PTY attachment; `src/mobile.rs` owns camera and incoming-URL setup.
`tauri.android.conf.json` and `tauri.ios.conf.json` select this bootstrap page
and mobile permissions. On every native home or machine route, the proxy
serves the bundled trusted application; daemons supply API data.
The public native library is `tend_native` on every platform; generated Android
and Xcode projects must be regenerated after the crate merge so their entry
points name that library.

## Native source preparation

Normal Tend native CLI/build wrappers run `bun run prepare:native-sources`
before Cargo. Run it explicitly before direct `cargo test` or `cargo metadata`.
It extracts the tracked, checksum-verified Wry 0.55.1 source archive into
ignored `.cache/native-sources/`, applies the two reviewed Android fixes that
honor existing main-frame-only script flags, and verifies every source file.
It fetches no package and modifies no user Cargo or SDK cache. The native build
checks the exact source receipt; mobile artifact manifests carry that receipt.
An altered prepared source fails rather than being silently repaired.

## What the launcher does

- **Scan** accepts only the installed computer's full home QR with a code and
  seal fingerprint. A bare code or unpinned URL cannot start pairing.
- The shell opens that exact sealed home route, verifies the pin, and lends
  its trusted page a one-use, short-lived invitation. The page creates its
  P-256 phone key there and removes the code fragment before exchange.
- On later launches, the shell reopens the remembered pinned home. A paired
  phone reads the home and the enrolled machines in its home-authored catalog
  together. Machine enrollment follows committed normal setup, and a route
  appears only after its pin and durable device-grant acknowledgment agree.
  Shipping automatic doors requires the signed-package review recorded in
  D038; a local build alone does not close that release gate.

## Prerequisites (this Mac, already installed)

- Homebrew casks `android-commandlinetools` (SDK root
  `/opt/homebrew/share/android-commandlinetools`) and `android-platform-tools`.
- Via `sdkmanager`: `platform-tools`, `platforms;android-35`,
  `build-tools;35.0.0`, `ndk;27.2.12479018` (Gradle fetches `android-36` on
  first build, as the generated project compiles against 36).
- JDK 17 (`openjdk@17`), Rust targets `aarch64-linux-android`,
  `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android`.
- `env.sh` exports `ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME` — sourced by the
  build script, never by a shell rc.

## Build

For signed GitHub release downloads on all platforms, see
[`docs/releases.md`](../../docs/releases.md). That pipeline uses the runner's
toolchains and durable distribution keys. The scripts below remain the local
paired development build with this Mac's defaults.

```bash
tend/apps/mobile/build-mobile.sh       # paired device release: Android APK + signed iOS IPA
# → tend/apps/mobile/dist/Tend-mobile-<timestamp>/{Tend-mobile.apk,Tend-mobile.ipa,SHA256SUMS}
tend/apps/mobile/build-ios-sim.sh      # debug build for the iPad/iPhone simulator (needs Xcode.app)
# → tend/native/tend-shell/gen/apple/build/arm64-sim/Tend.app
```

`bun run build:mobile-artifacts` is the release entry point. The obvious
platform names, `build-apk.sh` and `build-ipa.sh`, redirect to the same paired
workflow; their individual halves are available only to that orchestrator.
Both products are staged out of sight, and the timestamped release directory
is published only after the APK and IPA have both built and passed their
packaging checks.

`../../native/tend-shell/gen/android` and `../../native/tend-shell/gen/apple` are Tauri's generated
projects and are **not committed** (`.gitignore`). Each build script
regenerates a missing one (`tauri android init --ci` / `tauri ios init --ci`)
and then re-applies Tend's few edits through `gen-patch.sh` — idempotently, so
an existing project is simply patched again:

- Android (`app/build.gradle.kts`): `usesCleartextTraffic` becomes `"true"`
  for every build type (the template says `"false"` outside debug; the gateway
  is plain http on the LAN / overlay), and the release build type signs with
  the Android debug keystore (`~/.android/debug.keystore`, created on the first
  build) so the APK installs by file without a store or a real key. A plain
  `--debug` build also works but ships an unstripped Rust library (~118 MB).
- iOS (`gen/apple`): the `tauri` node shim is dropped in (Xcode's "Build Rust
  Code" phase runs `node tauri ios xcode-script` from that directory), the App
  Transport Security keys from `../../native/tend-shell/Info.ios.plist` are mirrored into
  `project.yml` (`info.properties`), and `xcodegen generate` rebuilds the
  xcodeproj. The script then checks the built `Info.plist` really carries
  `NSAllowsArbitraryLoads`.

Every patch step anchors on a line of Tauri's template and **fails loudly** if
that line is gone — a red build rather than a silently unpatched project. If a
Tauri upgrade moves the anchors, fix `gen-patch.sh`, not the generated files.

`../../native/tend-shell/tauri` is the matching two-line node shim for Android: Gradle's
rust-build task runs `node tauri android android-studio-script` from
`native/tend-shell`, and the shim hands that to `tend/node_modules/@tauri-apps/cli` —
this app has no package.json of its own.

## Install on the phone

USB debugging on, phone plugged in:

```bash
source tend/apps/mobile/env.sh
adb install -r tend/apps/mobile/dist/Tend-mobile-<timestamp>/Tend-mobile.apk
```

Or copy the `.apk` to the phone (AirDrop-equivalent, Drive, a USB copy), tap
it, and allow installs from that app when Android asks.

Then, on the installed computer: Settings → Connections → Allow connections,
make a pairing QR, and scan it with Tend on the phone.

## The sealed line (2026-09-03)

The shell's second native ability, beside the camera: a local door. The
complete QR carries the computer's seal fingerprint (`#pair=…&key=…`). The
launcher hands the shell the pipe door the QR named
(`wss://<relay>/h/<id>/pipe`) and the fingerprint (`open_line`); the shell
dials it, proves the home by the fingerprint (`../../native/tend-shell/src/connection/seal.rs`, the native port
of `apps/daemon/src/transport/seal.ts`), and serves the daemon's page to the webview from
`http://127.0.0.1:<port>/` (`../../native/tend-shell/src/connection/proxy.rs`, a hyper server; `../../native/tend-shell/src/connection/line.rs`,
the sealed request line). Nothing between the phone and the Mac reads a
byte, and the page is a secure context, so the P-256 device key works as it
does behind https. The launcher remembers `{lines, fingerprint}`
(`localStorage` `tend.line`) and opens the door on its own next launch; the
page's own device record does the rest. A QR without a key is refused.

The line is kept the way autossh keeps a tunnel: the door on 127.0.0.1 never
moves, and a dropped line is dialed again behind it on the next request
(`LineKeeper`), the doors tried nearest first. While the home is away the
door answers 502 and the page's own retry ladder paces the redials.

Tests: `cargo test` in `../../native/tend-shell/` — the seal's unit tests and
`tests/interop.rs`, which runs `bun tests/home.ts` (the daemon's real
`sealed-door.ts` on a WebSocket) and speaks HTTP to the local door as the
webview would: a head, a body, a stream, a 204, a wrong fingerprint refused
with 4403, a dropped line redialed. `bun` must be on PATH.

## Kept out of the shell

The shell owns QR scanning, a one-shot iOS launch-URL handoff, and the
sealed line's local door. No state beyond the webview's own storage and the
remembered line; the selected route remains the webview's. Push
notifications, product state, deployment authority, and a native terminal
remain outside the shell (`tend/docs/mobile-app-plan.md`).

## Scan (the launcher reads the desktop's QR)

Every address gets a bounded pre-flight request for the exact page the launcher
will open. The hard three-second race is independent of fetch cancellation, so
a stalled HTTPS relay request cannot leave the shell on “Opening…” forever. An
answered offline relay page still opens and performs its own same-address retry.
If a scan's camera closes without an answer (seen on emulators without Google's
ML Kit decoder), the form re-arms itself when the launcher returns to view.

The launcher's first press is **Scan**: the camera reads the complete pairing
QR shown by Tend on the computer. The native shell verifies its home route
and pin before the trusted page may consume the one-use invitation. There is
no typed-code or typed-address pairing fallback. The parse lives in
`bootstrap/pair-url.js` (`bun test apps/mobile/test/pair-url.test.js`).

- Native side: `tauri-plugin-barcode-scanner` (mobile targets only, `lib.rs`),
  reached from the page over `window.__TAURI__.core.invoke` (`withGlobalTauri`)
  — no bundler, no JS package. Capability `capabilities/scanner.json`
  (`barcode-scanner:default`, android + iOS).
- Android: the plugin's own manifest merges `CAMERA` (nothing to patch;
  `aapt2 dump permissions` shows it). iOS: `NSCameraUsageDescription` is
  re-applied to `gen/apple/project.yml` by `gen-patch.sh`; `build-ios-sim.sh`
  refuses a build whose plist lacks it.
- On Android the plugin decodes through Google's ML Kit module, which Play
  services downloads on first use. The **emulator cannot download it**
  (`ZappDownloader: No successful Zapp module downloads … VisionBarcode`), so a
  scan there opens the camera and never resolves; a real phone with Play
  services decodes. The virtual-scene trick for a future emulator proof: put
  a QR PNG at `$ANDROID_HOME/emulator/resources/poster.png` and a `poster
  front … position 0 0 -1.6` entry in `Toren1BD.posters`, boot with
  `-camera-back virtualscene` — the stock camera app shows the QR filling
  the view.

## iOS (the iPad)

The same crate and the same launcher page target iOS. `build-ios-sim.sh`
regenerates `gen/apple` on demand and builds for the arm64 simulator; the
Xcode project it produces is what a device build uses too.

iOS `RunEvent::Opened` supplies an incoming URL to the page through the
one-shot `take_opened_url` command. Only this launcher's relay origin and exact
`/i/<installation>/m/<machine>/` grammar are accepted. The validated route is
remembered before its first bounded probe, so a force-quit or an outage does
not send the next launch back to the legacy Mac route. The registered
`tend://open?url=<encoded direct URL>` wrapper exercises the same native event
in Simulator; a physical install can receive the direct HTTPS value through
`devicectl --payload-url`.

Needs **Xcode.app** (the Command Line Tools alone cannot run `xcrun simctl` /
`xcodebuild`). `env.sh` points `DEVELOPER_DIR` at `/Applications/Xcode.app`
so nothing needs `xcode-select` or sudo; the licence must have been accepted
once (`sudo xcodebuild -license accept`) and the iOS platform downloaded
(`xcodebuild -downloadPlatform iOS` — run it twice if `simctl` lists the
runtime but Xcode says it is not installed).

In place:

- Rust targets `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios`;
  Homebrew `cocoapods`, `xcodegen`, `libimobiledevice`.
- `../../native/tend-shell/Info.ios.plist` — App Transport Security opened for plain http
  (`NSAllowsArbitraryLoads` + `NSAllowsLocalNetworking`; a Tailscale address is
  not "local networking" to ATS) and the local-network usage sentence. Tauri
  merges this file at `tauri ios build` / `ios dev`; `gen-patch.sh` also writes
  the same keys into `gen/apple/project.yml` so the generated project carries
  them on its own.
- `tauri.conf.json` → `bundle.iOS.minimumSystemVersion` 16.0. No
  `developmentTeam` in the config: the team id comes from the
  `APPLE_DEVELOPMENT_TEAM` environment variable (see `env.sh`), so nothing
  personal lives in the repo.

A real iPad development run:

```bash
cd tend/native/tend-shell
source ../../apps/mobile/env.sh
export APPLE_DEVELOPMENT_TEAM=…                     # from Xcode › Settings › Accounts
../../node_modules/.bin/tauri ios dev                # a plugged-in iPad
```

For a distributable development-signed IPA, use the paired
`bun run build:mobile-artifacts` command above; it always emits the matching
APK from the same launcher sources.

Or open `gen/apple/tend-native.xcodeproj` in Xcode, pick your team under
Signing & Capabilities, choose the iPad, Run. A free personal team installs to
your own device for 7 days at a time; an Apple Developer membership lifts that.
The launcher then behaves exactly as on Android: scan the pairing QR shown
by the installed computer app.

**The iPad without the shell:** Safari → `http://192.168.0.217:7420/` →
Share → Add to Home Screen. `apps/mobile/web/mobile.html` carries Safari's web-app meta
(standalone, translucent status bar, "Tend" as the icon's name, touch icons),
so it opens full-screen like an app; Apple Pencil reaches the board as pen
pointer events. A fresh browser page has no native QR pin and cannot pair;
phone pairing requires the installed Tend app.

## Pairing uses the computer's QR

Turn on phone connections in Tend on a Mac or Linux computer, then scan the
complete pairing QR with the installed phone app. The QR names the home route,
one-use code, and seal fingerprint. The native shell verifies the pinned home
door and gives its page one short-lived pairing invitation. A typed code,
bare-code QR, relay page, or machine route cannot start pairing. The relay
origin is baked into `bootstrap/launcher.js` as `RELAY_ORIGIN` — the deployment's
one edit. The app icon is regenerated from
`../../native/tend-shell/icons/icon-1024.png` by `gen_patch_icons` (gen-patch.sh) on every
build, so a fresh `tauri android init`/`ios init` never ships the template's
logo.


## iPad device install
A bare Xcode ⌘R cannot work — the Build Rust Code phase needs the running tauri CLI. Instead: `source env.sh`, then from `../../native/tend-shell/`: `../../node_modules/.bin/tauri ios dev` and pick the iPad. Signing: `APPLE_DEVELOPMENT_TEAM` in env.sh; gen-patch bakes it into a regenerated project. Free-team installs expire after 7 days — rerun to refresh.

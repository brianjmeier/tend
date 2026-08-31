# Tend launcher

The Android app is a webview aimed at the Mac. It carries one page — the
launcher — which asks for the Mac's Tend address, checks that the daemon's
phone gateway answers, and then navigates itself to the app the daemon serves
(`http://<address>/`). Everything after that — pairing, the board, the chat —
is the daemon's own build, so the APK never goes stale against the Mac and
never needs rebuilding for a Tend release.

Architecture: **Tend Mobile → Tend Desktop (the daemon's phone gateway) → SSH → devbox.**
The desktop daemon must be running and its phone gateway turned on.

## What the launcher does

- One field, "Tend address" (`192.168.0.217:7420` — the address the desktop's
  Phone settings print). A bare host uses port 7420; a whole pairing URL with
  `#pair=…` is opened as typed, fragment included.
- **Open** probes `http://<address>/v1/health` (3 s) and, when it answers,
  remembers the address and replaces the page with `http://<address>/`.
- When it does not answer: "Tend is not answering at <address>." and the field
  stays open.
- On launch with a remembered address it probes and opens on its own. The app
  is entered with `location.replace`, so the launcher is not in the history
  behind it: Android's back button leaves the app; to change the address,
  relaunch while the old one no longer answers (the field then stays open).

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

```bash
tend/launcher/build-apk.sh          # release arm64 APK, signed with the debug keystore
# → tend/launcher/dist/Tend-mobile-<date>.apk
tend/launcher/build-ios-sim.sh      # debug build for the iPad/iPhone simulator (needs Xcode.app)
# → tend/launcher/src-tauri/gen/apple/build/arm64-sim/Tend.app
```

`src-tauri/gen/android` and `src-tauri/gen/apple` are Tauri's generated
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
  Transport Security keys from `src-tauri/Info.ios.plist` are mirrored into
  `project.yml` (`info.properties`), and `xcodegen generate` rebuilds the
  xcodeproj. The script then checks the built `Info.plist` really carries
  `NSAllowsArbitraryLoads`.

Every patch step anchors on a line of Tauri's template and **fails loudly** if
that line is gone — a red build rather than a silently unpatched project. If a
Tauri upgrade moves the anchors, fix `gen-patch.sh`, not the generated files.

`src-tauri/tauri` is the matching two-line node shim for Android: Gradle's
rust-build task runs `node tauri android android-studio-script` from
`src-tauri`, and the shim hands that to `tend/node_modules/@tauri-apps/cli` —
this app has no package.json of its own.

## Install on the phone

USB debugging on, phone plugged in:

```bash
source tend/launcher/env.sh
adb install -r tend/launcher/dist/Tend-mobile-<date>.apk
```

Or copy the `.apk` to the phone (AirDrop-equivalent, Drive, a USB copy), tap
it, and allow installs from that app when Android asks.

Then, on the desktop: Settings → Phone → turn the gateway on, read the address
and the pairing code; on the phone: open Tend, type the address, Open, type
the code.

## Not in the shell

No plugins, no commands, no state beyond the webview's own storage. QR
scanning, push notifications, and a native terminal are later milestones
(`tend/docs/mobile-app-plan.md`).

## Scan (the launcher reads the desktop's QR)

An `https` address (the relay's URL) is opened directly — TLS and the relay answer for reachability; the pre-flight health probe runs only for bare `http` LAN addresses, where a wrong port deserves a sentence instead of a blank error page. If a scan's camera closes without an answer (seen on emulators without Google's ML Kit decoder), the form re-arms itself when the launcher returns to view.

The launcher's first press is **Scan**: the camera reads the pairing QR the
desktop shows (a URL whose fragment carries `#pair=XXXX-XXXX`), remembers the
address, and opens the daemon's page, which pairs from the fragment. Typing an
address stays as the fallback under it. The parse lives in `page/pair-url.js`
(`bun test test/pair-url.test.js`).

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

Needs **Xcode.app** (the Command Line Tools alone cannot run `xcrun simctl` /
`xcodebuild`). `env.sh` points `DEVELOPER_DIR` at `/Applications/Xcode.app`
so nothing needs `xcode-select` or sudo; the licence must have been accepted
once (`sudo xcodebuild -license accept`) and the iOS platform downloaded
(`xcodebuild -downloadPlatform iOS` — run it twice if `simctl` lists the
runtime but Xcode says it is not installed).

In place:

- Rust targets `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios`;
  Homebrew `cocoapods`, `xcodegen`, `libimobiledevice`.
- `src-tauri/Info.ios.plist` — App Transport Security opened for plain http
  (`NSAllowsArbitraryLoads` + `NSAllowsLocalNetworking`; a Tailscale address is
  not "local networking" to ATS) and the local-network usage sentence. Tauri
  merges this file at `tauri ios build` / `ios dev`; `gen-patch.sh` also writes
  the same keys into `gen/apple/project.yml` so the generated project carries
  them on its own.
- `tauri.conf.json` → `bundle.iOS.minimumSystemVersion` 16.0. No
  `developmentTeam` in the config: the team id comes from the
  `APPLE_DEVELOPMENT_TEAM` environment variable (see `env.sh`), so nothing
  personal lives in the repo.

A real iPad:

```bash
cd tend/launcher/src-tauri
source ../env.sh
export APPLE_DEVELOPMENT_TEAM=…                     # from Xcode › Settings › Accounts
../../node_modules/.bin/tauri ios dev                # a plugged-in iPad
../../node_modules/.bin/tauri ios build --debug      # an .ipa under gen/apple/build
```

Or open `gen/apple/tend-mobile.xcodeproj` in Xcode, pick your team under
Signing & Capabilities, choose the iPad, Run. A free personal team installs to
your own device for 7 days at a time; an Apple Developer membership lifts that.
The launcher then behaves exactly as on Android: type the Mac's address,
Open, pair inside the daemon-served app.

**The iPad without the shell:** Safari → `http://192.168.0.217:7420/` →
Share → Add to Home Screen. `tend/ui/mobile.html` carries Safari's web-app meta
(standalone, translucent status bar, "Tend" as the icon's name, touch icons),
so it opens full-screen like an app; Apple Pencil reaches the board as pen
pointer events.

## Pairing is a code, never a URL

The launcher's two doors are **Scan the code** and **Type the code**. A typed
(or bare-QR) code goes to the relay's `/pair-lookup`, which answers which home
shows it; the launcher then opens `https://<relay>/h/<home>/#pair=<CODE>` and
the daemon's own page pairs from the fragment. The relay origin is baked into
`page/index.html` as `RELAY_ORIGIN` — the deployment's one edit. A scanned
Tend QR (a full URL) still opens directly. The app icon is regenerated from
`src-tauri/icons/icon-1024.png` by `gen_patch_icons` (gen-patch.sh) on every
build, so a fresh `tauri android init`/`ios init` never ships the template's
logo.


## iPad device install
A bare Xcode ⌘R cannot work — the Build Rust Code phase needs the running tauri CLI. Instead: `source env.sh`, then from `src-tauri/`: `../../node_modules/.bin/tauri ios dev` and pick the iPad. Signing: `APPLE_DEVELOPMENT_TEAM` in env.sh; gen-patch bakes it into a regenerated project. Free-team installs expire after 7 days — rerun to refresh.

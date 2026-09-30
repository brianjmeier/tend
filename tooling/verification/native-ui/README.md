# Native launcher smoke

This harness builds the reviewed source supplied by the caller into a separate
Tauri iOS simulator app. Its bundle identifier starts with `dev.tend.qa.` and is
unique per run. An independent XCTest UI runner launches that app and asserts
that the real webview exposes the Pairing code field and Scan button. It keeps
a screenshot attachment in the `.xcresult` bundle.

Requires existing Xcode, an available iOS simulator runtime, XcodeGen, Tauri
dependencies, and cached Rust dependencies/targets. It installs no dependencies
and forces Cargo offline. The app build uses Tauri's supported `--config` flavor
on both `ios init` and `ios build`; no packaged app manifest is rewritten.

Run from the repository, with an explicitly reviewed source checkout:

```sh
bun run tooling/verification/native-ui/run.ts prepare \
  --source /absolute/path/to/reviewed-checkout \
  --run /private/tmp/tend-native-ui-unique-run
bun run tooling/verification/native-ui/run.ts runner --run /private/tmp/tend-native-ui-unique-run
bun run tooling/verification/native-ui/run.ts app --run /private/tmp/tend-native-ui-unique-run
bun run tooling/verification/native-ui/run.ts test --run /private/tmp/tend-native-ui-unique-run
```

`prepare` accepts explicit `--runtime` and `--device-type` identifiers from
`xcrun simctl list`, during `prepare` only. Defaults describe the installed iOS
26.5/M5 iPad on the proof machine. `runner` and `app` can build in either order;
stages in the same run are serialized by a file lock. Logs, source hashes,
the QA build configuration, compiled app, runner, and result bundle remain in
the run directory. The final stage creates one dedicated simulator, lets
Xcode install and run the test artifacts, and shuts down only that device.
The device is retained for inspection. Repeating `test` creates another fresh
simulator and a separate `attempt-*` directory; previous evidence is preserved.
Tests have a five-minute external deadline in addition to XCTest's allowance.
Simulator creation, Xcode-version queries, shutdown, and state queries each
have a 30-second deadline. Once creation starts, failures in metadata or result
recording still enter cleanup. An uncertain create is reconciled only by that
attempt's unique simulator name. Shutdown, state verification, and final result
recording settle independently; errors retain the primary failure and every
cleanup failure. Overall success is recorded only after confirmed shutdown.

App builds bind the prepared first-party source and QA configuration before
and after compilation, then hash the app bundle. Runner builds bind the Swift
assertions and XcodeGen spec before and after compilation, then hash the built
runner and generated test specification. `test` refuses missing bindings or
drift before creating a simulator and checks again before launching XCTest.
Changing assertions requires rebuilding the runner; editing Swift alone cannot
attest an older compiled runner. Generated build directories are excluded from
the source inventory so legitimate builds do not invalidate their inputs.
The existing `node_modules` link and Cargo dependency cache are not source-hashed;
the first-party source, configuration, and resulting compiled artifacts are.

The runner sets `OS_ACTIVITY_DT_MODE=NO` only for the QA app: Tauri forwards
stderr into unified logging, and Xcode console mirroring can feed it back into
stderr. This leaves normal unified logs available and changes no app source.

Xcode and CoreSimulator require normal access to their host services; the
Codex filesystem sandbox can block them. Use the ordinary reviewed execution
permission path. This harness never changes screen lock, login, authentication,
or permissions, never opens the Simulator GUI, and never uses desktop control.
If XCTest reports that unlocking is required, stop and report that limitation.

The test does not enter a pairing code, open a camera, or contact a daemon. A
fresh simulator has no remembered Tend address or enrollment. It proves native
launcher rendering and accessibility only. Full phone/iPad acceptance needs a
separate isolated daemon/gateway fixture and native tests for pairing, board
interaction, keyboard/IME, appearance, reconnect, and credential revocation.
Neither `~/.config/tend/` nor the installed app belongs in that fixture.

Lifecycle and tamper checks use an injected external-command boundary and
temporary files; they start no simulator and use no global mocks:

```sh
bun test tooling/verification/native-ui/
```

## Paired empty Home

`paired-fixture.ts` extends the same owners for a fresh iPhone and iPad. It starts
an owned `127.0.0.1` relay on an allocated port, prepares a separate QA bootstrap
flavor, builds the runner and native app, and then invokes the signed packaged
daemon verifier with a bounded exercise. The daemon uses its own private state,
stations, and Unix socket. Its gateway starts disabled on port zero and is enabled
through the ordinary `gateway.configure` RPC. Each test receives a newly minted
`devices.pair` code after compilation, enters it through the native launcher,
and asserts empty Home and Settings, with no Inbox entry. Within that same XCTest invocation,
it terminates the app, waits for `.notRunning`, and relaunches the same app on
the same owned simulator. It waits for foreground and empty Home, refuses a
returned Pairing code field, and checks Settings and the absent Inbox again,
opening the tablet Sidebar first. Separately named before/after screenshot attachments keep
both checkpoints. The fixture confirms exactly one new enrolled device across
the entire pair-and-relaunch journey, so relaunch must not enroll another device.

Only run this command after the final shared UI candidate and its signed desktop
bundle have been reviewed together. It compiles a native app and runs both
simulators; a runner-only compilation is not a substitute for this journey.

```sh
bun tooling/verification/native-ui/paired-fixture.ts \
  /private/tmp/tend-native-paired-unique-run \
  /absolute/path/to/reviewed-checkout \
  /absolute/path/to/reviewed-signed/Tend.app \
  com.apple.CoreSimulator.SimRuntime.iOS-26-5 \
  <installed-iPhone-device-type> \
  <installed-iPad-device-type>
```

The outer run directory must not exist. It holds `fixture.json` and stage logs;
`native/provenance.json` binds the bootstrap, native app, runner, and each test
attempt. The daemon report links its private evidence directory and signed
executable hash. The supplied desktop bundle must contain the matching reviewed
mobile page: the verifier checks the packaged artifact's signature/hash, but does
not infer source provenance for an arbitrary caller-supplied bundle.

The QA bootstrap copies the source deployment assets, replaces exactly one relay
origin literal, and records both inventories before compilation. Only explicit
`http://127.0.0.1:<port>` origins are accepted. `app` refuses prepared asset drift;
`test` hashes all QA bootstrap assets again along with source/configuration and
compiled artifacts. No post-build app manifest changes are used. Pairing codes
are passed through the native test environment and a mode-0600 execution spec,
which is removed after the attempt; the JSON reports omit codes. XCTest may
record typed codes in its own trace. The private run directory and private daemon
state remain evidence and must not be published wholesale.

The exercise has a fifteen-minute bound. Native stage cancellation sends SIGTERM
to the Bun harness, which aborts active work and drains its bounded command/device cleanup. The native
owner allows 300 seconds, then a five-second SIGKILL join fallback. Its conservative
269-second bound includes nested/outer command joins (40), simulator readiness
query and optional boot (55), appearance restoration and readback (44), optional
probe collection (30), and shutdown/state verification (100). The 31-second margin
is a cleanup allowance; each rendered appearance predicate still has ten seconds.
The enclosing daemon exercise must allow 340 seconds for that cleanup before it
retires private services (300 + 5 + 35 seconds margin).
Primary and cleanup failures remain failures. Relay and daemon cleanup run after failed builds,
assertions, or enrollment checks. No installed app, daily-driver configuration,
Simulator GUI, screen lock, or system settings are involved.

The paired and same-app relaunch journey passed on both iPhone and iPad in
`/private/tmp/tend-native-paired-final-20260906h`. Each device returned to Home
without another code or enrollment; both owned simulators and private services
shut down cleanly. This proves that the daemon-served page's WebCrypto pairing
credentials survive app-process relaunch.
It does not prove the sealed native transport or recovery from a controlled
relay/daemon outage. Deterministic Opening/reconnect, System appearance,
keyboard/IME, builder, and CA02 remain separate acceptance extensions.

The next diagnostic checkpoint opens Settings after the relaunch assertions and
retains a screenshot plus the XCUI accessibility description, named by phase and
device. It waits for the source-defined Appearance label without assuming a
native radio role or selection representation. The phone stops at the Settings
index: its Appearance row combines the section name with a preference value and
has no explicit accessible label grounding an exact native button query. The
tablet opens on the Appearance pane. These attachments exclude the launcher and
pairing input; the diagnostic never opens Connections or changes a preference.
This observation extension passed on both devices in
`/private/tmp/tend-native-paired-final-20260906i`, with one enrollment per
device, confirmed simulator shutdown, and clean private-service cleanup. The
phone exposes the `Appearance system` button; tablet Light/Dark/System controls
are XCUI Other elements with selection values 0/0/1. The Settings screenshots
and accessibility attachments were inspected. This is not Light/Dark/System
acceptance, selected-preference persistence, sealed-native transport verification,
or controlled outage recovery.

The next harness extension continues after those observations. On the phone it
opens the observed `Appearance system` button; both devices then wait for the
Light, Dark, and System controls exposed as XCUI Other elements. It selects each
in that order and uses a bounded predicate to require value `1` on the selected
control and `0` on both others. Each selection retains its own named screenshot
and accessibility attachment for palette inspection. The original pairing,
same-app relaunch, and single-enrollment assertions remain in place.

This extension passed on both devices in
`/private/tmp/tend-native-paired-final-20260906j`, with a newly built runner,
one enrollment per device and clean simulator/private-service shutdown. All six
selection screenshots were inspected locally; sampled paper and content pixels
match the candidate light/dark tokens. Fable visual signoff remains pending
separate screenshot-export approval after automatic review rejected that export. It changes only the
app's appearance preference through Settings, without changing OS settings or
claiming preference persistence across another relaunch. Selecting System does
not prove response to an OS appearance change. Screenshots require separate
palette inspection; selected accessibility values alone do not prove colours.

The initial System response extension followed those preference checks. Within the same
foreground QA app, it captures `XCUIDevice.shared.appearance`, immediately
registers teardown restoration, and sets the owned simulator to Light, Dark,
then Light through that public XCTest device API. Each bounded predicate requires
the requested OS appearance, the app still foreground, and System selected (`1`)
with Light/Dark unselected (`0`). Separately named screenshots and accessibility
attachments record all three steps and the restored original OS appearance.
The normal path verifies restoration before success; teardown retries it if the
test fails before that verification. No app launch or termination occurs between
these OS changes. Pairing, the earlier relaunch, and enrollment checks stay intact.

The Native K run in `/private/tmp/tend-native-paired-final-20260906k` passed its
XCTest assertions and cleanup. Its `system-palette-evidence.json` records six of
eight matching Light/restoration samples, but both Dark-step screenshots still
showed the light surface more than three seconds after the OS setter. That is a failed
System appearance observation, not acceptance: device readback and selected
accessibility values did not prove the rendered colours changed.

Native L adds a rendered-surface regression to each running-app OS transition.
After OS readback, foreground state, and System selection agree, it crops the
opaque central content pixel from the app screenshot and renders that 1×1 image
into an explicit sRGB RGBA station. The sample must match the candidate surface
token: Light `(255, 255, 255)` or Dark `(28, 28, 31)`, with alpha 255 and at most
two levels of per-channel conversion tolerance. The centre lies in empty content
on both observed form factors. Each predicate has a ten-second bound, with no
fixed sleep; a failure reports the last sampled RGBA. Successful transition evidence is
captured only after the palette predicate passes. Runner and app compilation
succeeded in `/private/tmp/tend-native-paired-final-20260906l`. The phone test
failed at the Dark transition after ten seconds, reporting sRGB RGBA
`[255, 255, 255, 255]` instead of the required dark surface. The owned simulator
shut down and private daemon/relay cleanup completed without errors or remaining
endpoints. The fixture stopped on that failure, so L did not run the tablet.
This is the reproduced regression; no product fix or acceptance is claimed.

This tests an OS change in the running app, not
launching the app with a dark appearance, and does not test preference persistence
across a later relaunch. It changes neither host settings nor any installed app.
The corrected host stimulus below now owns appearance restoration independently
of XCTest teardown. A forced harness kill can still prevent cleanup and remains a
failure, never a successful appearance run.

The installed Xcode SDK documents `XCUIDevice.appearance` as get/set device UI
style, available on iOS 15 and later, in
`/Applications/Xcode.app/Contents/Developer/Platforms/iPhoneSimulator.platform/Developer/Library/Frameworks/XCUIAutomation.framework/Headers/XCUIDevice.h`
(lines 114–118). No Preferences UI navigation or host coordination server is used.

The lifecycle/orchestration tests inject native-command and RPC boundaries;
they do not constitute device acceptance. Run them alongside the native harness tests:

```sh
bun test tooling/verification/packaged-daemon.behavior.test.ts
```

The optional QA appearance probe is a diagnostic for the reproduced Native L
failure. Add `--appearance-probe` to `run.ts prepare`, or append that flag after
the six positional arguments to `paired-fixture.ts`. The paired fixture records
the option in its input evidence and keeps its existing pairing, test, and
cleanup path. The default build has no probe source.

Preparation copies `AppearanceProbe.mm` to the run's private `qa-probe` directory
and includes it in the QA XcodeGen target with ARC. The prepared probe hash,
project overlay, app build inputs, and signed app artifact are bound together;
source changes or removal after preparation/build refuse the relevant stage.
The generated Tauri entry point and product sources are unchanged.

The probe uses public UIKit window/screen/WKWebView appearance traits and override
values. It samples once per second with at most one pending WebKit JavaScript
call. Page observations contain only the dark media-query boolean, its bounded
change-event counter, the allowlisted root appearance value, and a bounded
hex/RGB surface token. It reads no URL, document text, credentials, or images.
The diagnostic's media-query listener does not change appearance. The native
file contains timestamps and these fields, or a fixed unavailable/error code.
Sampling stops after 120 seconds per launch or 120 total rows across relaunches;
the single app Documents file is bounded to 256 KiB and each row to 4 KiB.

After a test passes or fails, the Bun harness checks only the owned simulator's state. If
Xcode has shut it down, the opted-in probe path boots that same device before
querying `get_app_container` using its UUID and bound QA bundle identifier. It
reads only `Documents/tend-appearance-probe.jsonl`, retaining the existing no-follow,
field/value and size validation. The per-attempt copy and provenance retain its
hash and identity. This does not relaunch the app or read any other container file.
Missing/invalid data is a collection failure; the original test failure and
independent shutdown/state checks remain intact. Appearance restoration shares
the readiness check when both are needed; neither path creates a second device.

The diagnostic run in `/private/tmp/tend-native-paired-probe-20260906n` recorded
39 rows with unchanged Light native traits while XCTest requested Dark. Direct
`simctl ui` control of the same signed app then produced native and media-query
Light/Dark transitions; evidence is in
`/private/tmp/tend-native-traits-direct-20260906-host`. That isolates the ineffective
XCTest stimulus without establishing full paired application acceptance.

## Corrected live System stimulus

The current paired runner emits exactly four nonce-scoped readiness lines for
Light → Dark → Light → Dark. the Bun harness consumes those lines sequentially while it
waits on the owned xcodebuild process, whose output goes directly to its log file.
There is no background observer, pipe, network endpoint, or surviving worker to
join. Each exact ordered marker changes only the owned simulator through
`simctl ui <UUID> appearance`, then verifies host readback. A missing, repeated,
out-of-order, malformed or wrong-nonce marker fails the attempt. An incomplete
sequence is retained as a separate failure even if XCTest already failed.

The app stays foreground with System selected and both explicit choices unselected.
The unchanged ten-second pixel predicate requires the same opaque sRGB surface
tokens and tolerance. The unreliable `XCUIDevice.appearance` readback is no longer
used to attest the stimulus. No relaunch substitutes for a live transition.
The host captures original appearance before its first change and restores it
with verified readback before final shutdown, booting the same device if Xcode
already shut it down. Restoration failure remains independent of the test failure.

The outer command deadline includes observer work; each stimulus/readback command
has a two-second deadline plus bounded process cleanup. The reviewed correction
passed all four rendered phases on phone and tablet in
`/private/tmp/tend-native-paired-system-20260906o`. The overall fixture failed:
tablet appearance restoration timed out after reboot, although the native test
passed and shutdown completed. A separate bounded restoration verified Light
and Shutdown; the original failure remains recorded.

Cleanup now uses `simctl bootstatus <owned UUID> -b` for both Shutdown and Booted
states. `simctl boot` can return before the appearance service is ready; boot
completion was observed to wait for the system app in the separate recovery.
The existing ten-second readiness command bound, two-second appearance commands,
ten-second rendered predicates and total cleanup budget are unchanged. Stateful
command-boundary tests now refuse appearance access until boot completion.
The readiness correction passed independent review and the complete rerun in
`/private/tmp/tend-native-paired-system-20260906p`: both native tests, all eight
palette phases, original-appearance restoration, exactly one enrollment per
device, and simulator/private-service cleanup passed. Selected image hashes and
independent inspection are in
`/private/tmp/tend-native-system-selected-20260906p/native-acceptance-report.md`.
No product frontend or native theme code changed. This covers the paired Settings
scenario; broader keyboard, editor, outage and physical-device proof remains open.

The harness has no Python dependency. Bun runs the orchestration and its tests;
Xcode tools still own native builds. Kernel `flock` and descriptor-relative
`openat` reads use Bun FFI. Binary property lists are decoded by Apple’s `plutil`.
Prepare a fresh QA run after migrating: existing source/build hashes remain exact
and are never silently upgraded.

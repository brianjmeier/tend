# Native XCTest launcher proof — 2026-09-05

The isolated iPad XCTest smoke passed while the Mac desktop remained locked:
**1 test passed, 0 failed, 0 skipped**, 5.875 seconds in the test case.
Xcode launched the newly built QA app, observed it running in the foreground,
found its webview and Pairing code field, confirmed the Scan button, and saved
an XCTest screenshot. This is native launcher proof, not paired mobile acceptance.
The corrected harness was subsequently rebuilt and passed again with enforced
artifact identity and independent cleanup outcomes; see the follow-up proof below.

## Source and isolation

- Reviewed source: `/private/tmp/tend-shared-ui-candidate`, assembled from base
  `1d2d9ef71e199be97125ad5c3d876176b99cdbb5`; the root's active editor and
  replacement-journal changes were not included.
- Independent source/build directory: `/private/tmp/tend-native-ui-20260905a`.
  `provenance.json` contains per-file source hashes, app hashes, identity,
  simulator/result paths and outcomes. `reviewed-source-assembly.json` preserves
  the source review manifest. `harness/` preserves the final harness source.
- Fresh app: `candidate/native/tend-shell/gen/apple/build/arm64-sim/Tend QA.app`.
  Identifier: `dev.tend.qa.r00bebddd3e764ff6`.
- `qa.tauri.json` supplied this identity to both `tauri ios init --config` and
  `tauri ios build --config`. No existing packaged manifest was rewritten.
- Existing Xcode 26.6 (`17F113`), iOS 26.5 (`23F77`) arm64 runtime, XcodeGen,
  Tauri and cached Rust dependencies; Cargo was offline. No dependency installs.
- No desktop GUI, CUA, unlock/login/authentication changes, daily-driver state,
  DevBox, daemon, pairing or camera use. No commits or pushes.

## Evidence

All paths below are beneath `/private/tmp/tend-native-ui-20260905a/`:

| Evidence | Path |
| --- | --- |
| Fresh app build | `app-init.log`, `app-patch.log`, `app-build.log` |
| XCTest runner build | `runner-build.log` — TEST BUILD SUCCEEDED |
| Passing native run | `attempt-d4e7a167/test.log` — TEST EXECUTE SUCCEEDED |
| Passing result bundle | `attempt-d4e7a167/launcher.xcresult` |
| XCTest screenshot | `attempt-d4e7a167/attachments/846CDF1E-5F86-4C51-B418-1E1978F59FF1.png` |
| Attachment metadata | `attempt-d4e7a167/attachments/manifest.json` |
| Initial failed result | `launcher.xcresult`, `test.log` |
| Initial simulator screenshot | `simulator-diagnostic.png` |

The successful screenshot was visually inspected. It shows the real launcher;
a fresh-simulator Apple Intelligence notification also appears at the top.
It is evidence of rendering, not a clean marketing or visual-regression baseline.

Owned simulators are retained, **both shut down**, for exact later inspection
or cleanup. No global simulator cleanup ran:

- Initial failed attempt: `232192A0-50A4-4C48-86A4-C3E0EB9A5098`.
- Successful attempt: `72831650-6629-4B4C-91B6-9F86C62B5FE3`.
- Both: `com.apple.CoreSimulator.SimDeviceType.iPad-Pro-11-inch-M5-16GB`,
  runtime `com.apple.CoreSimulator.SimRuntime.iOS-26-5`.
- Their device directories are the corresponding UUID directories under
  `/Users/brianmeier/Library/Developer/CoreSimulator/Devices/`; their logs are
  under `/Users/brianmeier/Library/Logs/CoreSimulator/` with the same UUIDs.

## Failure and correction

The first XCTest run launched the app and reached RunningForeground, but the
first accessibility snapshot timed out. The simulator framebuffer showed the
launcher correctly rendered. The app's own log contained recursively nested
`[app] [stderr]` messages. The installed Tauri iOS logger redirects stderr into
unified logging; Xcode's console mirroring sent those messages back into stderr.

The runner now sets `app.launchEnvironment["OS_ACTIVITY_DT_MODE"] = "NO"`.
This is a QA process launch setting; normal unified logging remains available.
With that single launch-environment change, the same assertions passed on a
second fresh simulator. Neither the app implementation nor Mac security state
changed. The initial failed result remains inspectable.

Xcode had already shut down each simulator before the harness's final shutdown
request, which returned 149 / “current state: Shutdown.” The final harness
records and checks the actual state rather than treating this as a test failure.
The passing device's Shutdown state was also verified directly with `simctl`.

## Reproduce

From the Tend repository, use a nonexistent artifact directory:

```sh
python3 tooling/verification/native-ui/run.py prepare --source /private/tmp/tend-shared-ui-candidate --run /private/tmp/tend-native-ui-next
python3 tooling/verification/native-ui/run.py runner --run /private/tmp/tend-native-ui-next
python3 tooling/verification/native-ui/run.py app --run /private/tmp/tend-native-ui-next
python3 tooling/verification/native-ui/run.py test --run /private/tmp/tend-native-ui-next
```

The XCTest command used for the passing run was:

```sh
xcodebuild test-without-building -xctestrun /private/tmp/tend-native-ui-20260905a/attempt-d4e7a167/launcher.xctestrun -destination 'platform=iOS Simulator,id=72831650-6629-4B4C-91B6-9F86C62B5FE3' -parallel-testing-enabled NO -resultBundlePath /private/tmp/tend-native-ui-20260905a/attempt-d4e7a167/launcher.xcresult -test-timeouts-enabled YES -default-test-execution-time-allowance 90 -maximum-test-execution-time-allowance 90
```

Do not rerun into that existing result path: the harness creates a fresh
simulator and `attempt-*` directory for each test invocation. Ordinary sandbox
execution cannot reach CoreSimulator or Xcode's report caches on this host;
the build/test/export commands used reviewed execution outside that sandbox.
No screen unlock was required.

Python syntax validation passed with its bytecode cache directed into the
artifact directory. The app and XCTest runner compiled successfully; the actual
native behavior test passed. This harness changes no SDK/domain architecture.

## Next explicit extension

After source cleanup/review, add an isolated local daemon/phone-gateway fixture
and native phone plus iPad tests for enrollment, real board interaction,
keyboard/IME, appearance, reconnect and revocation. Keep daemon state, simulator
credentials and output owned by that fixture. This proof intentionally stops
before that extension and does not establish camera or physical-device behavior.

## Follow-up: lifecycle and enforced provenance

Independent review found that ownership began too late, cleanup failures could
mask the primary failure, two metadata commands were unbounded, and recorded
hashes did not prevent source or artifact drift. These are corrected in the
final harness:

- Simulator ownership starts with creation, before any post-create metadata or
  manifest operation. Creation and Xcode-version calls are bounded, as are
  shutdown and state queries. An uncertain creation is reconciled only against
  the attempt's unique owned name.
- Shutdown, state verification, and final manifest writing settle independently.
  `HarnessFailure` retains the original exception and each cleanup exception.
  Native success is separate from overall success; cleanup failure records an
  overall failed result. A manifest-write failure attempts a separate failed
  `outcome.json`. Subprocess termination/join errors also preserve the primary.
- App build records bind prepared first-party source and QA configuration
  before and after compilation, and hash the complete app. Runner build records
  bind Swift assertions and the XcodeGen spec before and after compilation,
  and hash the compiled products and generated test specification. Missing
  records or drift refuse execution before creation and again before XCTest.
- Generated build directories are excluded from source identity; valid builds
  do not invalidate themselves. The live `node_modules` link and dependency
  caches are not part of the source hash claim. Compiled app/runner artifacts are
  hashed. Run stages use a file lock to prevent lost build-record updates.

`run_test.py` exercises the external-command boundary with injected processes
and temporary files, without global mocks or simulator side effects. **12 tests
pass**. Cases include source/config/app/runner tampering, edits during compilation,
post-create manifest failure, uncertain creation, combined native/cleanup/write
failures, already-shut-down devices, metadata timeout, process termination/join
failure, and stage ownership. The post-create tampering test first failed because
the changed app could still reach the test command; the second verification
before XCTest fixed it, and the test now proves refusal plus owned cleanup.

The final native proof uses a new run directory, preserving all earlier evidence:

- Run: `/private/tmp/tend-native-ui-20260905b`.
- Same reviewed source checkout; 1,064 first-party source file hashes.
- New app identity: `dev.tend.qa.r04711cb7d1454c52`.
- App and runner rebuilt successfully with build-time records: 9 app files and
  43 runner/product files hashed. A private APFS copy of the earlier owned Cargo
  target cache avoided redundant dependency compilation; no shared target writes.
- Fresh owned simulator: `3CBE3173-A85D-40A1-B441-45D0A5BDFA7B`.
- Attempt: `attempt-8791d136`; native **1 passed, 0 failed, 0 skipped**,
  5.852 seconds in the test case.
- `provenance.json` records `testStatus: passed`, `status: passed`,
  `shutdownState: Shutdown`, and no cleanup errors. The shutdown command returned
  149 because Xcode had already shut down the device; the independent state query
  verified that exact owned UUID.
- Result: `attempt-8791d136/launcher.xcresult`.
- Screenshot: `attempt-8791d136/attachments/CADE091F-B873-4AE7-96F5-B0F277840688.png`.
  Visually inspected; the real launcher and pairing controls are visible.
- Unit log: `unit-tests.log`; final harness snapshot: `harness/`.

The three retained, shut-down simulator UUIDs are the two from the initial proof
and the final UUID above. Each device and log directory uses that exact UUID
under the previously documented CoreSimulator roots. Nothing was globally cleaned.

The final successful command was:

```sh
python3 tooling/verification/native-ui/run.py test --run /private/tmp/tend-native-ui-20260905b
```

Its concrete XCTest command and 30-second lifecycle commands are recorded in
`attempt-8791d136/test.log`, `create.log`, `shutdown.log`, `shutdown-state.log`,
and `xcode-version.log`. The paired-gateway extension remains out of scope.

## Paired-harness extension — implementation awaiting final candidate

The bounded next slice now reuses the existing native artifact/simulator owner
and signed packaged-daemon lifecycle. A loopback-only relay and private gateway
fixture mint fresh codes after compilation, and the new XCTest test enters each
code through the real launcher before asserting empty Home, Inbox, and Settings
on phone and tablet. Enrollment inventory must grow by exactly one per test.
The bootstrap is copied and flavored before build; its complete asset inventory
is bound alongside the source, QA configuration, and compiled artifacts.

Behavior tests cover the exercise's live-daemon window, failure/deadline cleanup,
loopback admission, ephemeral execution-spec removal, bootstrap tampering, and
the two-device orchestration's success/native/enrollment/relay-cleanup outcomes.
These are harness proofs, not native paired acceptance. The native app and device
runs remain explicitly gated on the final reviewed shared UI candidate and the
matching signed desktop bundle. The typed-code route does not attest the sealed
native connection; Opening/reconnect, relaunch, System appearance, keyboard,
builder, and CA02 remain out of this slice.

The author performed local tidy-up, followed by the agreed single independent
cleanup/review of the frozen eight-file snapshot. That review found no useful
structural cleanup; it identified a cancellation-budget mismatch and the need
to make the README's native-proof wording prospective. The correction now gives
Python 200 seconds for its audited 170-second unwind, five seconds for forced
join, and the enclosing exercise 240 seconds. A real command-boundary regression
failed at the old 95-second limit, then passed with a 130-second cleanup process
inside the live private daemon owner; both owned processes were joined before
return. All 19 focused Bun tests and full type checking pass. The corrected
snapshot is frozen for the bounded delta recheck. This review was performed by
the independent board reviewer; Claude was rate limited and no Claude pass is
claimed.


## Paired phone and tablet proof — 2026-09-06

The final bounded paired journey passed on fresh iPhone 17 and iPad Pro 11-inch
M5 simulators, using iOS 26.5 and the reviewed 80-file shared UI candidate.
Both XCTest cases entered a newly minted code through the real launcher,
reached empty Home, found Inbox and Settings, and verified the pairing field
was gone. The tablet test opened its prescribed collapsed Sidebar before
checking navigation. Enrollment inventory grew from zero to one to two devices.

The run is `/private/tmp/tend-native-paired-final-20260906g`; `fixture.json`
records overall **passed**, no cleanup errors, daemon exit zero, no forced kill,
and no retained endpoints. Its reviewed source is
`/private/tmp/tend-shared-ui-candidate`; the matching signed desktop artifact is
`/private/tmp/tend-preview-HNid4E/Tend Preview.app`. All 80 source manifest
identities were rechecked before native execution. That candidate's full Bun
suite passed with 3,414 tests, 68 skips and zero failures; all types, dependency
boundaries, desktop/mobile/sidecar builds also passed.

Native evidence beneath the run directory:

- Phone: `native/attempt-46a279ad/launcher.xcresult` and `test.log`.
- Tablet: `native/attempt-d3a447fc/launcher.xcresult` and `test.log`.
- Screenshots: `phone-attachments/3241DC3D-D59A-40AE-BB5C-41FFD87D5E37.png`
  and `tablet-attachments/E7AF2214-2748-4D67-AF1C-0C3EF11C0A1D.png`.
  Both were visually inspected; neither contains a pairing code.
- Each attempt's `shutdown-state.log` verifies its exact owned simulator is
  Shutdown: phone `849A5B07-B163-4C29-A022-B29C8155AA2E`, tablet
  `C531FF40-54AE-460C-9B7D-CDE6ABE93B95`.
- `native/provenance.json` binds prepared source, QA signing inputs, app,
  runner and native outcomes. Packaged daemon lifecycle evidence is
  `/private/tmp/tend-packaged-daemon-ANHtCf`.

Earlier failed runs remain intact. The first paired run exposed missing QA
keychain entitlements; the generated simulator-only XcodeGen overlay now binds
the own application identifier and exactly one own keychain group through the
ordinary Tauri build. Strict signature and Mach-O entitlement verification
remain enforced. The correction passed 25 focused command-boundary cases,
an actual app build and independent delta review. Run F then passed phone
pairing but exposed the test's incorrect assumption that tablet navigation was
already expanded. Its bounded, reviewed Swift correction was proved by run G.
No product frontend source was changed for these harness corrections.

This establishes typed-code pairing and empty Home navigation in native iOS
containers. It does **not** prove native sealed transport: typed-code lookup
uses the daemon-served page credential/WebCrypto path. Process relaunch,
controlled outage/reconnect, revocation, System appearance, keyboard/IME,
context interaction and physical-camera checks remain separate acceptance gaps.
No installed daily-driver app or daily settings were touched.


## Same-app relaunch proof — 2026-09-06

The independently reviewed two-file extension passed on both iPhone and iPad
in `/private/tmp/tend-native-paired-final-20260906h`. Within each single XCTest
invocation, the same app terminated, reached `.notRunning`, relaunched and
returned to empty Home without entering another code. Inbox and Settings were
available again, including through the tablet Sidebar. The fixture still
observed exactly one enrollment per device, with no duplicate on relaunch.

The same reviewed UI80 candidate and signed desktop bundle were used. Native
results are `native/attempt-293ec182/launcher.xcresult` (phone) and
`native/attempt-f2107afd/launcher.xcresult` (tablet) beneath that run directory.
Separately named before/after screenshots are exported under `phone-attachments`
and `tablet-attachments`; the after screenshots were visually inspected.
`fixture.json` records passed with no cleanup errors. The private packaged
daemon at `/private/tmp/tend-packaged-daemon-qAdyQY` exited zero without forced
kill or retained endpoints. Exact owned simulator shutdown was verified for
`436AC56B-A242-48C0-B58E-241DC4B4BF89` and
`B472F56C-5917-4D2F-816D-AA3A23221FD1`.

This closes only the page-credential relaunch check. It adds no evidence for
sealed native transport, controlled outages, revocation, appearance or physical
input. Source provenance and the reviewed before/after Swift/README patch are
under `/private/tmp/tend-native-relaunch-extension-20260906`; the README's final
evidence paragraph was updated after the passing run.

## Settings observation — 2026-09-06

The reviewed observation extension passed on iPhone 17 and M5 iPad in `/private/tmp/tend-native-paired-final-20260906i`. Pairing and same-app relaunch retained one enrollment per device; the fixture exited 0, both owned simulators shut down, and private daemon/relay cleanup reported no errors or remaining endpoints. Settings screenshots and accessibility text were inspected locally. The phone index exposes `Appearance system`; the tablet exposes XCUI Other elements `Light`, `Dark`, `System` with values `0`, `0`, `1`. This grounds the next selection checks without claiming appearance changes, explicit-preference persistence, System following OS changes, sealed-native transport, or outage recovery. Private full XCTest results may contain pairing input and must not be published wholesale.

## Native appearance selection — 2026-09-06

The independently reviewed Light → Dark → System extension passed on both owned devices in `/private/tmp/tend-native-paired-final-20260906j` (process exit 0). Each selection observed exactly one selected accessibility value and captured its screenshot/AX; original pairing/relaunch assertions and one-enrollment-per-device checks stayed green. Both simulators shut down and private daemon/relay cleanup reported no errors, forced kill, or remaining endpoints. Local inspection covered all six selection screenshots. `palette-evidence.json` records exact screenshot hashes and sampled paper/content RGB matching the shared candidate tokens: light/System `#f7f7f5`/`#ffffff`, dark `#151517`/`#1c1c1f`. This does not prove text contrast, System reacting to an OS change, or explicit-preference persistence across another relaunch. Fable visual review remains pending: automatic approval review rejected sending the screenshots to Anthropic despite standing source-export authorization; the coordinator requested approval for only these six inspected settings captures. No Fable invocation ran.

## System transition regression — 2026-09-06

The K run (`/private/tmp/tend-native-paired-final-20260906k`) passed its native OS-readback, foreground, System-selection, restoration and pairing/relaunch assertions, and private cleanup exited cleanly. It did **not** pass rendered System-following acceptance: both OS Dark step-2 captures remained light. `system-palette-evidence.json` retains all eight transition/restoration screenshot hashes and measured pixels; six light/restoration captures match and both required dark captures do not. The independent native source/configuration audit found no explicit iOS theme pin, and captures occurred more than three seconds after the setter. A bounded rendered-surface predicate is being added to the native test before diagnosing a product fix. Source-only Fable diagnosis is authorized and running separately; screenshots remain local pending the already-requested export approval. This observation must not be reported as completed System appearance support.

The source-only Fable audit completed without edits. Its report is
`/private/tmp/tend-system-appearance-source-audit-result-20260906.md`.
It found a separate desktop defect: the native appearance port receives the
resolved Light/Dark face even for System, and Tauri applies an app-wide macOS
appearance override. No caller sends `setTheme(null)` to restore OS following.
The WebKit feedback effect still needs a native reproduction; explicit Dark →
System while the host is already Light can test this without changing host
settings. Detached board windows also only paint a remembered face at startup.
The audit found no corresponding mobile native override, so these findings do
not explain or resolve the iOS observation. The independently reviewed Native L
test now checks the actual central content pixel through a bounded sRGB RGBA
predicate.

Native L compiled and reproduced the phone failure in
`/private/tmp/tend-native-paired-final-20260906l`: System stayed selected and OS
Dark read back correctly, but the ten-second pixel predicate still observed
`[255, 255, 255, 255]`. XCTest failed at `PairingSmoke.swift:123`; the fixture
exited 1 and did not reach the tablet. Simulator
`F6831CC9-F828-4C42-83D7-CD0D41A6BFEC` reached Shutdown with no cleanup errors.
The private daemon at `/private/tmp/tend-packaged-daemon-PrdfyN` exited zero,
without forced kill or retained endpoints. K remains the prior evidence that
both device classes showed the same symptom.

The separate desktop reproduction was not run: the isolated preview started,
but native UI inspection returned a locked-Mac limitation after a prolonged
tool wait. No appearance control was operated. The verified QA preview process
was stopped with SIGTERM and its owner exited 143. Manual unlock remains needed
for that observation; the desktop source finding is not runtime acceptance.

After Brian unlocked the desktop, the original signed preview reproduced the
desktop defect on 2026-09-06. The host preference read Dark before launch and
again after the transition; it was never changed. In Settings, explicit Light
selected successfully and rendered the light palette. Selecting System then
changed the native accessibility radio values to Light `0`, Dark `0`, System
`1`, but the visible surface stayed white on repeated observations. Native UI
screenshots and accessibility observations are retained in the task. This
confirms the user-visible Light → System failure on a Dark host, without
claiming an independent inspection of WebKit's media-query internals.

The preview retained its original System preference and quit through its own
menu shortcut. Its launcher exited zero; the isolated start lock, socket and
daemon lock were absent afterward. The installed app and host settings remained
outside the test. Fable's separate five-file source correction subsequently
passed a baseline-red/current-green check and all 96 affected tests, three type
projects and dependency checks. Cleanup, final review, and a newly built native
preview remain required before claiming the correction works on desktop.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*

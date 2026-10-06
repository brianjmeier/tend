# Dedicated Simulator Safari verification plan

Status: planning only. No device was created, booted, erased, shut down, installed to, or driven. No native build, source change, app launch, or current QA-phone interaction occurred. This file is the sole owned output of this task.

## Recommended scope

After the final audit candidate is assembled and desktop comparisons are complete, create one new, uniquely named iPhone Simulator and use its Safari to open the private audit renderer on port 50175. Drive Safari and every application interaction through CUA in the Simulator window. This adds real iOS Simulator WebKit, browser chrome, software keyboard, touch-style pointer delivery and viewport behavior to the evidence.

It does **not** prove the packaged Tend mobile shell, sealed native proxy, QR enrollment, device grants, camera, terminal attachment, physical-device gestures or release signing. The audit harness uses the trusted local-view development adapter and production renderer/client over its owned daemon. The current native-machine route has different opaque-frame restrictions; Safari success must not be promoted to that security or native integration claim.

The already booted, unrelated QA phone remains running and untouched. Do not reuse its Safari storage or window. Do not select `booted`, `all`, or a device by a nonunique model label for any mutation.

## Grounding and prerequisites

Read sources: `AGENTS.md`, `docs/rebuild-plan.md`, `.agents/skills/verify-tend/SKILL.md` and its feature index, `tooling/verification/desktop-preview.md`, `apps/mobile/README.md`, `apps/mobile/build-ios-sim.sh`, `apps/mobile/env.sh`, `docs/mobile-first-run.md`, `docs/mobile-connections.md`, and this audit's `execution/isolation-plan.md` / continuation record.

Root has observed Xcode.app, xcodegen, an available iOS 26.5 runtime and the cached Linux Bun 1.4.2 artifact. This task confirmed the local simctl executable at `/Applications/Xcode.app/Contents/Developer/usr/bin/simctl`. Read-only simctl list/help attempts inside this agent's restricted shell could not connect to CoreSimulatorService and reported Operation not permitted opening its log. These errors do **not** establish that the runtime is missing or the service is broken outside the sandbox. No service restart or permission change was attempted. Root should perform the scoped read-only inventory through its permitted environmental-command path before creation; if that still fails, report the limitation rather than restarting shared simulator services.

Safari verification needs no xcodegen, Cargo, Linux runtime, Tend.app build, developer team, pairing or dependency installation. Leave all those caches and native outputs alone. The native desktop preview workflow is a separate later proof: it requires its own fresh identifier, manifest, empty stations, private state and offline build; it is not an entry point for this Safari plan. The mobile build script regenerates shared ignored native outputs and uses the normal app identity, so do not run it for this goal.

## Ownership record before preparation

Root creates an evidence directory such as `execution/evidence/mobile-safari-<fresh suffix>/` and records:

- Final source revision plus uncommitted-diff hash and the exact immutable host/runtime activation fingerprint; do not refresh source halfway through this run.
- Current audit owner manifest, private socket/state roots, doctor result and exact ready page URL.
- A fresh device name such as `Tend Audit 01a10753 Mobile <fresh suffix>`, selected device-type identifier, selected installed runtime identifier, and the newly returned device UDID.
- Complete simulator inventory before creation, with all existing booted UDIDs explicitly marked unowned. The new UDID must not occur in that inventory.
- Creation command/result, device state transitions, CUA window title matching the unique name, screenshots and cleanup result.

Current recorded private page is:

`http://127.0.0.1:50175/@fs/Users/brianmeier/.codex/worktrees/2c4b/tend/.cache/verification/ui-audit/run-wrXerK9t/audit.html`

The current audit manifest recorded in the isolation plan is `.cache/verification/ui-audit/run-Rg4ld5vX/launch.json`, superseding the older launch owner. Treat this as a starting reference, not permanent truth: root must resolve the current owner and rerun its doctor. Do not reuse a stale PID, nonce or predecessor manifest. Port 50175 alone does not prove instance identity.

## Environmental preparation, later only

Use the already installed Xcode per command, without changing global xcode-select or HOME:

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices available --json
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list runtimes --json
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devicetypes --json
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl help create
```

Choose an available iPhone type supported by the installed iOS 26.5 runtime; record the returned identifiers rather than guessing their strings. Prefer a normal phone viewport near the audited 390px width, but record the actual device/viewport instead of claiming an exact match. Runtime/device differences belong in the evidence caption. Do not download another runtime.

After validating local simctl syntax, root may perform the isolated preparation using task-specific variables populated from the observed inventory:

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl create "$tendQaDeviceName" "$tendQaDeviceType" "$tendQaRuntime"
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl boot "$tendQaDeviceUdid"
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices available --json
```

Capture the create output as `tendQaDeviceUdid` before booting, check it is a new valid UDID, and persist it to the ownership record. Do not infer ownership from a matching name alone. Poll the exact device state with bounded reads while keeping progress communication; avoid an unbounded boot wait. CLI creation/boot are environmental preparation only. Do not use simctl openurl, launch, IO screenshot, UI appearance controls, XCTest, WebDriver or a Playwright CLI to drive or capture this run.

## CUA-only native interaction

1. Acquire Simulator through CUA (`await cua.getApp("Simulator")`, or its verified application path) and read the returned API documentation. Use only documented CUA window/menu/input/screenshot capabilities. No shell `open`, AppleScript or GUI-driving command substitution.
2. Inspect the Simulator windows/menu through CUA. Select/open the window whose title names the exact freshly owned QA device. If Simulator initially shows the unrelated booted device, do not type, rotate, change settings, launch apps, or dismiss its screen. Use the app's observed device/window menu to select the uniquely named new device first. Verify the window title again before each sequence.
3. Open Safari in that owned device through its visible Home Screen/app search. Use the CUA-observed controls and ordinary address field to enter the exact private audit URL. Do not use the URL-launch CLI. Handle only local first-run Safari prompts; no Apple ID or external account is needed.
4. Confirm that the visible renderer has the expected synthetic fixture stations and final candidate controls. Simulator loopback reachability must be observed here; do not assume it from host curl. If 127.0.0.1 cannot reach the owned listener, preserve the failed screen and diagnose the existing listener. Do not expose it on all interfaces or switch to a daily gateway as an expedient.
5. Keep native Safari chrome and actual keyboard behavior in the evidence. Use the software keyboard through CUA; do not change global Simulator keyboard preferences that might affect the unrelated phone. Rotate only the owned device if landscape is useful and the CUA menu identifies it. Record actual orientation, viewport/browser bars and keyboard state for each capture.
6. Capture images and the available native accessibility snapshot through CUA. A native-app snapshot may not expose a full browser DOM or precise CSS geometry. Use only the information actually available; do not fabricate DOM/ARIA or bounding-box assertions from pixels. No injected application setter or page-evaluation script substitutes for a user action.

## Final-candidate checks

Use the already prepared private fixtures and supported UI doors. Capture stable landing plus focused/expanded/refused states, not just the shell. Suggested order:

- Backlog: long request and reply remain within the phone; Markdown headings/list/code/long bare URL visible; Filters excludes automation; Project no-match keeps Back and returning restores context.
- Retrospective: open a finding through its ordinary row, read detail, return. If native keyboard activation is exercised, name the exact keyboard route used rather than assuming desktop key behavior.
- Tunnels: type invalid 70000, see the accepted 1024–65535 reason with retained input; use only the private fixture's refusal case to check correction without a real tunnel.
- Day: enter Goal text/repository, tap away, fold and reopen, verify draft; submit/cancel only to the private fixture if an outcome is required. Keep General save scope and separate immediate sections legible; inspect completed wrap-up shelf and row-local refusal.
- Worker desk: Source-visible Find, partial-search Browse recovery, full resource identity and failed/pending distinction; Board shows the phone toolbar and More exposes every omitted tool. Open/close controls without drawing or altering a real board.
- Settings/chrome: count meaning, outgoing requests, branch-sensitive recovery labels and source-preparation disclosure; opening disclosure or settings must not perform an external setup action.

For any intentional private-fixture write, retain the actual CUA action, visible result and independent read through the existing owned audit helper/client/socket. A screenshot alone does not prove persistence. Do not follow synthetic external links. Preserve fixture before/after data so mobile outcomes do not corrupt desktop comparison evidence.

## Cleanup and completion record

Before cleanup, save CUA captures and the result/limitations ledger. Close only the owned Safari tab/window as appropriate through CUA. Do not quit the entire Simulator app while unrelated devices/windows exist.

Re-read simulator inventory. Verify the target UDID matches the creation record and its unique QA name; verify the pre-existing booted UDIDs remain present. Then use exact-device environmental cleanup only:

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl shutdown "$tendQaDeviceUdid"
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl delete "$tendQaDeviceUdid"
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices available --json
```

If it is already shut down, record that observed state rather than masking every command error. Never use shutdown all, erase all, killall, wildcard deletion or an existing device UDID. Cleanup deletes only the created device and its Safari storage; screenshots and ownership evidence remain. The audit server and dependency link belong to their existing owners and stay running until root's normal cleanup boundary.

Completion means: dedicated device ownership verified; final candidate loaded and actual named interactions captured; relevant private state outcomes checked; exact created device removed; unrelated QA phone preserved. Report “iOS Simulator Safari/WebKit verification” with runtime/device identifiers and explicit coverage. Do not report a native Tend mobile-shell or physical-device pass.

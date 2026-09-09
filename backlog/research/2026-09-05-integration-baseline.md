# Delivery integration baseline

2026-09-05. These are baseline and focused results, not completion of the 53-ticket
goal or final-code approval.

## Current checkpoint — 2026-09-05 20:06 UTC

[PR #6](https://github.com/brianjmeier/tend/pull/6) is rebase-merged after
single Claude cleanup, independent Astra Medium source and assembly review,
3,212 passing tests, 66 skips, zero failures and 15,653 assertions. All three type
projects, 310-module boundaries and a fresh debug native build pass. The exact
candidate's signed daemon passes ready health and joined clean shutdown; the old
bundle fails the same gate with SIGKILL before readiness. The merged change is
the approved entitlement plus a standalone post-sign CLI verifier and proof.
Automatic preview-build enforcement remains in the separate preview harness.

The two active implementations are Fable's CodeMirror editor foundation and the
internal replacement journal/recovery slice. Public replacement remains refused.
No additional retained ticket is closed by the signing fix. Brian's new final
whole-suite test-quality/testability audit is recorded as pass 6 and an explicit
completion requirement; it runs after the feature/integration/performance work.

## Historical checkpoint — 2026-09-05 19:52 UTC

[PR #4](https://github.com/brianjmeier/tend/pull/4) and
[PR #5](https://github.com/brianjmeier/tend/pull/5) are now rebase-merged.
Main is `0c609540` after public context loading. The public-load candidate's
final full suite passes 3,204 tests, 66 skips, zero failures and 15,621 assertions.
All three type projects, 310-module dependency boundaries and desktop/mobile/
sidecar builds pass. Independent Astra Medium review cleared the final 17-file
assembly. The configured-root alias and catalogue failures below were corrected.

Brian approved the single additional macOS executable-memory entitlement. The
rebuilt isolated signed app at `/private/tmp/tend-preview-gWhjCh` now answers
`/v1/health` with `status: ready`. The signed build completed successfully;
the packaged-daemon gate subsequently passed against the actual signed bundle
(ready health, joined exit 0, no cleanup errors or endpoints). The same gate
rejected the prior bundle with SIGKILL before readiness and retained the failure
evidence. Cleanup/review of the tooling is in progress; signing is not merged yet. The Mac is locked, so this proves daemon startup,
not final native visual acceptance. Installed Tend and daily contexts are untouched.

Prepared replacement hosting passed its single Claude cleanup and independent
Astra Medium review. Coordinator post-cleanup suites: 161 passing tests, zero
failures, 833 assertions. The final coordinator core type rerun also passed after packaging
tooling froze. Public replacement remains refused; journal recovery is next.

Brian approved installing CodeMirror. Six CodeMirror packages and their transitive
dependencies are installed, with only package/lock additions; Fable is building
the bounded copy-owned editor foundation. SS-04 remains open for backend/board
integration and actual device evidence. Brian explicitly deferred DevBox access
and Linus-specific checks until he returns; local testing and Docker are allowed.
EFF-01–03 remain the only closed retained tickets.

## Historical checkpoint — 2026-09-05 19:25 UTC

[PR #2](https://github.com/brianjmeier/tend/pull/2) is rebase-merged at
`f57fcb8497a62d81166049483efc9fe82823d4fd` after the LSP fault-test correction,
3,038 passing tests, 66 environment/platform skips, zero failures and 15,007
assertions. The final independent Astra Medium review is recorded publicly.

[PR #3](https://github.com/brianjmeier/tend/pull/3) is rebase-merged at
`2af316d23f0d08ad915419b92133cba1aa08376f`. It fixes first-snapshot phone ownership
pins. Final checks: 3,041 pass, 66 skips, zero failures, 15,128 assertions; all
types, 304 dependency boundaries and desktop/mobile/sidecar builds pass. One
Claude cleanup and independent Astra Medium review are complete. An isolated
phone simulator paired successfully and visibly remained connected after app
relaunch; that native evidence precedes the behavior-preserving cleanup.

The separate context custody candidate passes 3,181 tests, 66 skips, zero
failures and 15,540 assertions after rebasing onto PR #2. The public local-load
candidate has four full-suite failures under correction: configured ancestor
aliases at the state/context roots are rejected by strict filesystem admission,
and one user-tool catalogue assertion omits the approved verb. They are not
complete or merged.

Fable's Home/Settings findings are corrected and independently reviewed. The
real paired-root empty-context regression now preserves authentication until an
explicit credential refusal; root's affected 341 tests and 1,432 assertions pass,
with UI types. An integrated native build revealed that macOS kills the signed
Bun FFI adapter with CODESIGNING / Invalid Page. A tiny differential probe proves
that one additional executable-memory entitlement resolves it. The signing
choice is pending Brian's decision; no product signing or installed app was
changed. Native UI verification of the latest combined build remains blocked
at daemon startup. EFF-01–03 remain the only closed retained tickets.

Earlier sections below preserve their dated evidence and are superseded by
this checkpoint where they describe pending PR #2/#3 or native pairing results.

## Runtime PR candidate — 2026-09-05

[PR #1](https://github.com/brianjmeier/tend/pull/1) contains the reviewed EFF-01–03
foundation, remote EFF-04 ownership work and backend prerequisite repairs at
`1c45d45c7f1b1f0196ba5ce336458e564e4650ee`. The isolated candidate passes plain
Bun 1.3.5 tests: **3,014 pass, 65 skips, zero failures, 14,787 assertions**.
All types, 304 dependency boundaries, desktop/mobile-web and sidecar builds pass.
Independent source, assembly and corrective-test reviews are clean. Its first
run found an omitted test helper and a repeated in-process compiler failure;
both were corrected and the complete rerun passed. See the PR's candidate
verification record for scope and logs. The corrected migration test also lives
in this working tree now.

The independent review is recorded on GitHub, and PR #1 merged on main at
`e7b92f46193b1b192da08e272c85c8768c61ef27`. EFF-01–03 are complete; EFF-04–05
remain open. Automatic approval initially refused the missing review record;
Brian explicitly authorized posting it, and the subsequent merge check passed.
His immediately subsequent instruction selects rebase-and-merge for future PRs.
Opt-in legacy acceptance, native interaction and Linux
execution were not run for this isolated candidate; current-tree acceptance
evidence below remains separate.

Current-tree reservation cleanup and final custody review are also complete.
The final corrected generation/boot/remote callers pass **101 tests, 466 assertions**;
all types and 315 boundaries pass. The earlier post-cleanup six-file run passed
211 tests but preceded that correction. Canonical create/recovery integration now passes its independent cleanup review
and fresh six-file coordinator gate: **227 tests, 1,057 assertions**, zero
failures, with all types passing. Public local-create `contexts.load` integration
is underway; no additional publication or ticket completion is implied.

The file-authoring save/LSP backend also passed independent review and coordinator
verification: **24 helper tests, one platform skip, 240 assertions**, plus **two
real daemon acceptance tests, 43 assertions**. SS-04 frontend and device gates
remain open. Fable is implementing the bounded UX-04 Home/Settings slice.

## Historical helper draft and native pairing diagnosis — 2026-09-05

[Draft PR #2](https://github.com/brianjmeier/tend/pull/2), commit
`e126e72f20f11090b77dac4072da273940295e1d`, contains only the eight file-authoring
helper files. Its independent assembly review is
[recorded on GitHub](https://github.com/brianjmeier/tend/pull/2#pullrequestreview-5122436253).
All types, 304 dependency boundaries and desktop/mobile-web/sidecar builds pass.
Its full suite found one process-probe EPERM failure: **3,037 passed, 66 skipped,
one failed**. Ten repeats of the completion suite found **38 passes, 12 failures**,
mostly initialization hitting the fixture's 150 ms timeout before its intended
protocol fault/cancellation. The draft remains blocked on correction and reruns.
The real-daemon acceptance proof is excluded from this smaller PR and explicitly
labelled as larger-tree evidence in its README.

After the Mac was unlocked, one fresh isolated native pairing attempt produced
exactly one pair 200, one session 200 and one board-stream 200, then returned to
an empty pairing form. Temporary relay instrumentation logs request category and
status only; restarting that disposable relay reset its in-memory rate limits.
The phone snapshot projection omitted machine pins; the decoder normalized that
omission to an empty array, triggering credential removal. A read-only probe
confirmed the chain. The first backend correction preserved local-only contexts,
but independent review found its first snapshot could still omit pins before
installation-view initialization. Correction and native rerun remain pending.

## Latest integrated checkpoint — 2026-09-05 16:35 UTC

The repository-owned acceptance harness is now decoupled from private setup.
Its single cleanup and independent review are complete, as are the retained
source-generation and file-helper cleanup passes. The earlier status entries
below are historical and are superseded here.

Packaged Bun 1.3.5 plain `bun test` passes **3,257 tests, 68 skips, zero failures,
16,000 assertions**, across 273 files in 393.67 seconds. The run began before a
final one-line cleanup correction restoring the custody check after the last
awaited destination probe. A fresh post-correction generation/pin/boot/remote
caller run passes **107 tests, zero failures, 455 assertions**; the new regression
first observed publication incorrectly run once and now proves zero calls and
an absent destination. The pre-correction focused hosting/pin/generation group
passed 145 tests / 723 assertions. These scopes distinguish the whole-suite run
from the final affected-code verification.

Enabled acceptance passes **39 tests, zero failures, 307 assertions**, including
real authored file read/freeze/readback RPC. File helpers independently pass
**15 tests, one platform-specific skip, 195 assertions**, after cleanup, with an
isolated strict TypeScript check. All core/UI/example types and dependency checks
pass. Desktop/mobile web builds pass; standard sidecar artifacts were rebuilt
successfully again after the final correction. Linux artifacts building is not
Linux runtime execution evidence.

Logs: `/private/tmp/tend-retained-file-combined-{full,types,deps,desktop,mobile,acceptance}.log`,
`/private/tmp/tend-final-probe-root-{callers,sidecar}.log`, and
`/private/tmp/tend-file-authoring-post-simplify-{root,types}.log`.

The four original reload/suspension findings and their ADR correction were
reconciled against current code in the [prerequisite review](../../docs/reviews/2026-09-05-checkpoint-prerequisite.md).
Canonical publication/recovery remains planned work. The Mac is currently
locked, and dev-brian SSH still lacks an active gcloud account; native visual
and Linux runtime signoff remain open. No implementation PR has merged and no
whole-ticket completion follows from these checkpoint results.

## Historical verification and permission checkpoints

## Morning steering and permissions

Brian authorized private Tend backend source sharing with Claude Code and the
previously blocked private-setup read/copy operation. He then directed that the
acceptance suite instead be decoupled from that private setup, using explicit
dependency injection without module mocking, spies or global substitutions.
The harness correction is planned; its existing private-setup dependency is not
a current verification result. Backend cleanup is now authorized and starts with
one scoped `/simplify` pass, followed by our diff inspection, checks and review.
The earlier pending-consent entries below describe their historical runs.

## Completed runtime and journal cleanup passes

The runtime/bootstrap/activation/loop/managed-work group and the private journal
have each completed one Claude Code `/simplify` pass, followed by clean independent
Astra final reviews. Packaged Bun 1.3.5 passes **78 runtime tests / 378 assertions**
and **53 journal/filesystem/build tests / 189 assertions**, with zero failures.
All core/UI/example types and 315 dependency boundaries pass. The recompiled
journal proof completes 100 stage/reopen/rebuild cycles with **6 → 6 descriptors**.
See the runtime and journal reports for precise scope and logs. The journal is
private staging; canonical publication and activation are still future work.

Native UI access and the original design artifact are available again. The
missing TDA-07 phone-row proposal was recovered and its bounded frontend follow-up
has started. Acceptance workload fixtures are being made repository-owned before
the shared harness switches away from private setup and global substitutions.
No new full-suite result or native interaction signoff is implied by these
focused checks; no implementation PR has merged.

## SSH pool focused verification

The frozen pool lifetime slice passes its six-file caller gate: **269 tests,
six platform-specific skips, zero failures**, 1,405 assertions. Core types,
314 dependency boundaries and scoped whitespace checks pass. Independent final
review is clean; details and logs are in the
[remote coordination report](2026-09-05-effect-remote-coordination.md).

This result precedes the next whole-repository gate. The private source journal
is still in implementation and review, and canonical publication remains later
work. No ticket or merge is complete on the strength of this focused result.

## Provisioner and filesystem custody integration recheck

The frozen provisioner lifetime and filesystem custody-transition slices pass
plain Bun 1.3.5 `bun test`: **3,151 pass, 66 skipped, zero failures**,
15,539 assertions across 266 files in 307.28 seconds. All core/UI/example types,
313 dependency boundaries, standard sidecar builds and diff whitespace checks
pass. Logs: `/private/tmp/tend-provisioner-custody-{full,types,deps,sidecar}.log`.
Both slices have clean independent final reviews.

The [custody report](2026-09-05-context-source-custody-proof.md) records the
compiled transition proof and explicit disarmed-cleanup error semantics. The
[remote report](2026-09-05-effect-remote-coordination.md) records provisioner
rollback, lease release and error-reporting evidence. Journal durability,
canonical publication and SSH pool migration remain separate implementation
work. Native/Linux execution and the outstanding approval gates remain open;
this is not ticket completion or a merged delivery.

## SSH gateway, remote-hosting queue and filesystem extension recheck

The frozen EFF-04 gateway/remote-hosting and CB-02 filesystem extension slices
pass plain Bun 1.3.5 `bun test`: **3,137 pass, 66 skipped, zero failures**,
15,486 assertions across 266 files in 309.81 seconds. All core/UI/example types,
313 dependency boundaries, desktop/mobile-web builds and standard sidecar builds
pass. Diff whitespace checks pass. Logs:
`/private/tmp/tend-gateway-hosting-fs-{full,types,deps,desktop,mobile,sidecar}.log`.

The Tend-only opt-in acceptance group passes **10 tests, 66 assertions** in
35.15 seconds (`/private/tmp/tend-gateway-hosting-fs-acceptance.log`). Its private
setup root is redirected away from the separate `brian-setup` repository.
Independent final reviews are clean for all three slices. The
[filesystem extension report](2026-09-05-context-source-filesystem-extension-proof.md)
records the exact macOS arm64 ABI and compiled adapter proof; the
[remote report](2026-09-05-effect-remote-coordination.md) records shutdown,
recovery and caller evidence.

Linux execution, native visual interaction, broader private-setup acceptance
and backend Claude cleanup consent remain outstanding. These results do not
complete publication, EFF-04, any merge, or the overall 53-ticket goal.

## Remote coordination and captured compiler integrated recheck

The first EFF-04 remote coordinator/ownership slice and CB-02 captured compiler
proof pass plain Bun 1.3.5 `bun test`: **3,122 pass, 66 skipped, zero failures**,
15,379 assertions across 266 files in 306.30 seconds. All core/UI/example types,
313 dependency boundaries, and desktop/mobile-web/standard sidecar builds pass.
Logs: `/private/tmp/tend-eff04-cb02-compiler-{full,types,deps,desktop,mobile,sidecar}.log`.
Both frozen slices have clean independent Astra code reviews.

The [compiler report](2026-09-05-context-source-build-proof.md) includes actual
compiled Mac worker execution and the supported input limits. The separate
[remote caller rerun](2026-09-05-effect-remote-coordination.md) passes 188 tests.
Full private-setup acceptance, backend Claude cleanup consent, native interaction
and Linux execution remain pending. No PR is merged and these results do not
complete EFF-04, CB-02 or the overall goal.

## Managed-work follow-up verification

Managed-work now uses activation-owned Effect drains. Independent final review
is clean after correcting invalid async starts that could leave rejected native
Promises unobserved. The fresh-process regression and focused caller tests pass:
**58 tests, 269 assertions** (`/private/tmp/tend-eff03-managed-invalid-green.log`).
The combined managed-work and context-source proof passes plain Bun 1.3.5
`bun test`: **3,102 pass, 66 skipped, zero failures**, 15,306 assertions across
264 files in 295.35 seconds. All core/UI/example types, 312 dependency boundaries,
the sidecar build and diff whitespace checks pass. Logs:
`/private/tmp/tend-eff03-managed-cb02-{full,types,deps,sidecar}.log`.
Both frozen slices have clean independent Astra reviews. The filesystem proof's
compiled Mac execution and remaining Linux/compiler/publication limits are in
[its report](2026-09-05-context-source-filesystem-proof.md).

The Tend-only opt-in acceptance group passes **10 tests, 66 assertions** in
34.27 seconds (`/private/tmp/tend-eff03-managed-isolated-acceptance.log`). It uses
disposable authored contexts and redirects `BRIAN_SETUP_ROOT` away from the
private setup. Automatic approval review rejected the broader enabled run
because it reads the separate private `brian-setup` repository. Explicit consent
for that read and disposable copying is pending; the earlier broad acceptance
result below predates this managed-work change and is not a current full pass.

## Activation and selectable guidance integrated recheck

The EFF-03 activation/loop slice and CFG-03 guidance sources pass plain Bun 1.3.5
`bun test`: **3,076 pass, 66 skipped, zero failures**, 15,108 assertions across
262 files in 296.25 seconds. All core/UI/example types and 310 dependency
boundaries pass. Desktop, mobile-web and sidecar builds pass. Logs:
`/private/tmp/tend-eff03-cfg03-integrated-{tests,types,deps}.log` and
`/private/tmp/tend-eff03-cfg03-{desktop,mobile,sidecar}-build.log`.

After that full run, final review corrected the test Pi's aborted-turn behavior:
aborting leaves follow-ups queued rather than executing them. Two deterministic
RPC regressions prove queue retention and later execution, plus idle queue-only
behavior. Final RPC/host tests pass **41 tests, 150 assertions**, including the
real Pi no-prompt probe, and core types pass. Logs:
`/private/tmp/tend-cfg03-queue-final.log` and `tend-cfg03-queue-final-types.log`.
The final-code opt-in acceptance run passes **33 tests, one skipped**, 255
assertions in 74.26 seconds (`/private/tmp/tend-eff03-cfg03-acceptance.log`).

Independent reviews are clean for activation/loop ownership, guidance custody,
and the separate atomic prompt correction. The real isolated guidance probe
proves selection and source identity, not model compliance. This run preceded
the managed-work migration verified above. Backend Claude cleanup authorization, native
interaction, provider/Linux access and the broader goal remain outstanding;
none of these checks declares a ticket merged or the 53-ticket goal complete.

## EFF-02 integrated recheck

The runtime acquisition hierarchy, joined stream cleanup, slow-consumer envelope
ordering, and board-authoring additions pass plain Bun 1.3.5 `bun test`:
**3,055 pass, 66 skipped, zero failures**, 15,016 assertions across 260 files
in 283.96 seconds. Core, UI and example types pass; dependency checks pass for
308 modules. Desktop, mobile-web and sidecar builds also pass using the existing
Bun 1.3.5. Vite retains its large-chunk advisory; bundle capacity/performance work
has not been declared complete by these builds.
Logs: `/private/tmp/tend-eff02-integrated-final-{tests,types,deps}.log` and
`/private/tmp/tend-eff02-sidecar-build.log`.
Web build logs: `/private/tmp/tend-eff02-{desktop,mobile}-build.log`.

Opt-in acceptance also passes: **33 pass, one skipped, zero failures**, 255
assertions across nine files in 73.88 seconds. Log:
`/private/tmp/tend-eff02-acceptance.log`. The skipped live-profile case retains
the explicit real-Pi/provider limitations documented separately. Native UI
access was checked again at approximately 10:02 UTC; the Mac remains locked.

The first combined run exposed 52 renderer/phone failures: four example DOM
fixtures replaced the global browser realm after renderer setup had cached it.
Each fixture now reuses an existing realm. New fresh-process regressions prove
both shared-realm responsive controls and standalone fixture setup, with bounded
child execution. Independent review is clean, and the full rerun above includes
the repair. No product behavior changed to accommodate the tests.

These results do not waive backend Claude cleanup authorization, native visual
interaction, original-artifact comparison, or real-provider/Linux acceptance.
No implementation PR is merged and no retained ticket is declared complete.

## Required local gates

- `bun run check-types`: core, renderer and examples pass before the active
  kit/runtime revisions.
- `bun run check-deps`: 304 source modules pass at that same baseline.
- `bun test`: host run passes **2,952 tests, 65 skipped, zero failures**, 14,382
  assertions across 250 files (289.82 seconds). Initial sandbox execution denied
  local sockets, tmux and tool-cache writes; the host rerun establishes the result.
- Cached Wrangler is used through a temporary `bunx --no-install` wrapper. No
  package installation is part of the test run.

The skipped baseline cases include opt-in acceptance scenarios, Linux-only
provisioning/systemd checks, and relay variants inapplicable to particular
implementations. Linux and actual Pi/native checks remain explicit delivery
work; the skip count is not a waiver.

## Acceptance fixture repair

The opt-in worker scenarios assumed the work profile (monorepo, workers state
namespace and configurable model routes), but copied Brian's currently selected
personal profile. Initially its Tend Git URL was refused by the fake transport;
allowing that URL exposed the real mismatch: personal repository/state paths and
model policy did not match the work-profile scenarios. No production defect or
permission to change Brian's selection follows from that mismatch.

`installContext` now selects the work profile in the disposable copied Workers
source before activation. Existing context code and the real daemon continue to
run unchanged. No installed selection or source repository is modified. The
transport-only attempted fix was removed.

- Red: full opt-in run had 16 failures with the unconfigured copy; after allowing
  the URL the peer-inspection assertion still proved the wrong repository/path.
- Green: `TEND_ACCEPTANCE=1 bun test tests/acceptance/collaboration.test.ts` passes
  all four existing scenarios and 33 assertions.
- Adjacent: `TEND_ACCEPTANCE=1 bun test tests/acceptance` passes **30 tests,
  one skipped, zero failures**, 230 assertions across seven files (71.36 seconds).
  The remaining skip points to external profile suites and actual Pi checks;
  those remain WC-03 delivery evidence, not covered by the fixture agents.

These commands require local socket/process permission and use temporary state,
local Git/service doubles and deterministic fixture agents. They do not run a
paid model, mutate GitHub, or replace the daily driver. Final /simplify and
independent review of the fixture change are still required before merge.

## Native baseline during the first implementation slices

- `cargo test --manifest-path native/tend-shell/Cargo.toml --locked --offline`:
  **121 tests pass** (110 library, nine interoperability, two release-consistency),
  one opt-in launchd case ignored. The initial sandbox attempt failed six Unix
  socket fixture binds with `PermissionDenied`; the host rerun passes all six.
  Logs: `/private/tmp/tend-goal-cargo-host-tests.log`.
- The opt-in `macos_launchd_loads_and_restarts_a_disposable_agent` test
  separately passes (one test, 10.10 seconds). It creates a unique test job,
  verifies restart after termination and removes it; installed Tend is untouched.
  Log: `/private/tmp/tend-goal-launchd-test.log`.
- `bun run build:mobile` passes against the in-progress kit slice.
- `CARGO_NET_OFFLINE=true bash apps/mobile/build-ios-sim.sh --ci` passes,
  producing `native/tend-shell/gen/apple/build/arm64-sim/Tend.app`. No app is
  installed. Log: `/private/tmp/tend-goal-ios-sim-build.log`. Native interaction
  and final-code checks remain pending.

- `CARGO_NET_OFFLINE=true tauri android build --debug --apk --target aarch64
  --ci -- --offline` passes using the existing Android toolchain, producing
  `native/tend-shell/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`.
  No emulator/app install occurred. Log: `/private/tmp/tend-goal-android-build.log`.

## Visual verification constraints and motion finding

At 07:23 UTC, native UI access reports that the Mac is locked and cannot
automatically unlock it. Original-artifact comparison and native interaction
evidence remain pending; browser fixtures do not substitute for those checks.

Glaxnimate's installed CLI imports `packages/kit/motion/leaf-loader.json` and
exports `/private/tmp/tend-leaf-glax.rawr`, retaining rotation, position and scale
keyframes. However, frame 17 renders identically when the blade's animated skew
is replaced with zero (`b8edc4b0a557448f73a96bd291032ac261dbe75f` for both PNGs),
and the native document contains no skew/shear property. The native editable
export therefore drops the required bend. This initial export failed the bend check. Fable subsequently replaced layer
skew with animated path geometry, expanded the composition to avoid clipping,
and supplied the native `packages/kit/motion/leaf-loader.rawr` source. Native
CLI renders at the bend peak and an intermediate frame now differ from the
zero-bend control; frame 17 is unclipped. See the Fable implementation report
for the repair evidence. Moving playback, reference-artifact comparison and
native UI signoff remain pending. The earlier GUI crash stack was in
accessibility hierarchy inspection; CLI imports/renders succeed.

## Build runtime selection

The shell's default Bun is `/Users/brianmeier/.bun/bin/bun` **1.3.2**. Sidecar
builds require the PTY API introduced by 1.3.5, so the unqualified build refused
to proceed. The existing `/opt/homebrew/bin/bun` is **1.3.5** and has
`Bun.Terminal`; no installation or global configuration change is necessary.
`PATH=/opt/homebrew/bin:$PATH bun run build:sidecar` passes and produces the
native daemon/CLI plus Linux runtime, bundle and descriptor in the ignored
native binaries directory. Log: `/private/tmp/tend-goal-sidecar-build.log`.

The initial matched Effect measurements used 1.3.2 and remain labeled as such.
The seven-pair matched 1.3.5 repeat is complete, with measured tradeoffs and
independent review recorded in the supervisor comparison report and runtime
ADR. Use the existing 1.3.5 executable in isolated run instructions and final
shared verification.

## Latest focused integration results

- After System appearance persistence was added, the complete offline native
  suite passes **123 tests** (112 library, nine interoperability, two release
  consistency), with the same one opt-in launchd case ignored. That opt-in case
  passed separately above. Log: `/private/tmp/tend-goal-cargo-system-tests.log`.
- Canonical kit exports and mobile palette: 16 tests / 440 assertions pass,
  with an independent read-only correctness review finding no substantive issue.
- System persistence/resolver: 59 Bun tests / 189 assertions and 12 focused
  native settings tests pass; independently reviewed. Fable's App hookup is
  still being completed, so these are not full integration approval.
- Repaired leaf/control behavior: 95 kit tests pass in three consecutive runs,
  about six seconds each, after actual Claude `/simplify`. Independent review
  found all four earlier behavior issues addressed. Polling boolean values
  fixes the measured DOM-formatting timer stall; no widened timeout remains.
- The combined renderer/mobile/examples run exposed Bun's browser-CSS import
  cache contaminating a later daemon text import. The template test now invokes
  the real compiler in a clean process, preserving actual CSS assertions and
  matching the separate runtimes. Focused: seven tests / 417 assertions.
  Reproduced combined run: **774 pass, zero failures**, 3,255 assertions in
  18.15 seconds. Independent review found no substantive issue. Logs:
  `/tmp/tend-combined-templates-repro1.log` and
  `/tmp/tend-combined-templates-final.log`.

None of these focused results closes the visual/native interaction gates or the
required backend Claude cleanup gate, which awaits sharing authorization after
automatic approval review rejected that action. No implementation PR is merged.
Real Pi configuration and the failed provider-access probe have their own report.

## Complete current-slice recheck on Bun 1.3.5

The final shared-system, supervisor prerequisite and System appearance code
passes plain `bun test`: **3,002 pass, 65 skipped, zero failures**, 14,834
assertions across 252 files in 295.24 seconds. Core/UI/example types and all
307 dependency boundaries pass. Desktop, mobile-web and sidecar builds pass;
the iOS simulator app and Android APK were rebuilt successfully from the same
code. Generated ICNS output differed only in entry order; every icon entry was
byte-identical, and that build-only diff was removed.

Logs are `/private/tmp/tend-goal-first-slice-{tests,types,desktop-build,
mobile-build,sidecar-build,ios-build,android-build}.log`. These are verification
artifacts for the first implementation group, not completion of the backlog.
The build outputs have not been installed or launched against the daily driver.
The Mac still reports locked; native interaction and artifact comparison remain
unverified. An isolated desktop start harness is being prepared using the
existing debug/direct-child seam and separate app identity/settings.

The opt-in current-code acceptance rerun also passes: **30 tests, one skipped,
zero failures**, 230 assertions in 72.27 seconds. Log:
`/private/tmp/tend-goal-first-slice-acceptance.log`. The remaining live-profile
skip and real-provider access blocker remain explicit in the Pi report.

## Isolated desktop build

The reviewed build-only harness completed with cached Bun 1.3.5 and offline
Cargo. Staged app: `/private/tmp/tend-preview-OdrQUy/Tend Preview.app`; identifier
`dev.tend.qa.f9db584c`; its dedicated App Support directory contains verified
settings naming `/private/tmp/tend-preview-OdrQUy/contexts`. The manifest captures
seven artifact hashes. Logs and the build/configuration manifest remain in that
preview root; dispatch log is `/private/tmp/tend-goal-desktop-preview-build.log`.
No app was launched or installed, no daily-driver settings/socket/contexts or
LaunchAgent was used, and no `HOME` override was made.

Use the documented harness start procedure after launcher review and Mac unlock;
the inner app is not the supported isolated entry. The reviewer approved the
build-only path and found a competing-start/process-recording race in `start`;
that race is now fixed and independently re-reviewed. Root reran all 18 harness
tests successfully and performed the read-only preflight against this actual
bundle: identity, seven hashes, settings, ownership and loopback endpoints pass.
No native process was launched. This debug app is native UI verification
material, not release-performance evidence or a completed handoff.

## Lifecycle fixture and public launch injection checkpoint

The repository-owned lifecycle fixture completed one authorized Claude cleanup
pass and independent review. The coordinator reran its real Unix-daemon/local-Git
suite with packaged Bun 1.3.5: **5 pass, 0 fail, 32 assertions**. Focused
TypeScript and whitespace checks also pass. The proof retains shared clone
completion custody, moved subtree ancestry, authenticated mail, PID termination
and clone reclamation. Post-spawn state updates now preserve ancestry fields
that reconciliation may have changed while a clone was pending.

The PR Reviewers and Planner examples accept injected launch builders while
keeping their Pi defaults. Independent review is clean; the coordinator reran
**25 tests, 74 assertions, zero failures**. These are prerequisites for the
acceptance-world migration, not proof that its 32 scenarios have migrated or
that a live model/native device flow passed. Logs: `/private/tmp/tend-fixture-single-simplify-root.log`, `/private/tmp/tend-fixture-single-simplify-types.log`,
and `/private/tmp/tend-example-launch-root.log`.

## Reviewed delivery checkpoint, 2026-09-05 22:02 UTC

The earlier sections are historical checkpoints. Nine reviewed Tend-only slices have now merged; the installed daily driver and its configuration remain untouched. The three most recent merges are:

| Slice | Merged result and evidence |
| --- | --- |
| [PR #7](https://github.com/brianjmeier/tend/pull/7) | Internal durable source replacement and restart recovery; 3,285 tests passed, 66 opt-in skips, zero failures; types, dependency boundaries and desktop/mobile/sidecar builds passed. Public replacement remained disabled. |
| [PR #8](https://github.com/brianjmeier/tend/pull/8) | Self-contained acceptance harness with explicit service dependencies and real daemon/process/Git behavior; 3,297 tests passed, 67 opt-in skips, zero failures, plus 39 enabled acceptance cases. Removes 12 obsolete fixture files and fixes atomic follow-up prompt submission. |
| [PR #9](https://github.com/brianjmeier/tend/pull/9) | Copy-owned relative-placement and small Mermaid-flowchart board helpers; 3,308 tests passed, 68 opt-in skips, zero failures, plus the enabled authored-action board proof. Native editing and stale-anchor handling remain open. |

Each slice has an independent Astra Medium review and a recorded single cleanup pass. Final merged main is `9eca88a651abcd19a7be9e50f96153e3d2929d58`. These are reviewable foundations, not closure of the complete 53-ticket goal; EFF-01–03 remain the only closed retained tickets.

Two replacement availability defects were found before public enablement: a known wrong expected ID could retain a durable destination reservation, and a wrong digest could acquire exclusion before refusal. The internal correction now records definite pre-effect rejection before releasing custody and retains uncertain outcomes for recovery. Its independent review is clean; the isolated candidate's 40 enabled acceptance cases pass, while its final whole-suite gate is still running. Public preflight and corrected-request behavior are a separate active integration step.

The native harness has demonstrated an isolated iPad launcher through supported XCTest, including actual app startup while the Mac remained locked. The paired phone/iPad extension has only runner compilation and process/orchestration proofs so far. A real 130-second cancellation regression now verifies nested cleanup and daemon availability; independent review cleared the corrected timeout budgets. No paired native run, camera scan, native keyboard acceptance or sealed-connection claim follows from these harness checks.

Shared UI, editor and motion work remains gated on the outstanding Desk loading-status accessibility correction and final Fable visual verification. Fable reached its account limit; its reported reset is 23:00 UTC. The shared UI candidate was rebased without changing any of its 78 reviewed file hashes. No alternate model has edited that pending frontend correction. Devbox/remote publication, complete integrated pairing, performance work and the final pass-6 whole-suite test-quality audit remain unfinished.

## Replacement delivery and polling checkpoint, 2026-09-05 22:37 UTC

[PR #10](https://github.com/brianjmeier/tend/pull/10) merged the internal durable rejection correction. [PR #11](https://github.com/brianjmeier/tend/pull/11) then enabled local replacement through the approved `contexts.load` operation. Its final candidate passed 3,341 tests, with 68 opt-in skips and zero failures, and all 40 enabled acceptance cases. All three TypeScript projects, 310 dependency boundaries and desktop/mobile/sidecar builds passed. Independent source and assembly review were clean after one bounded cleanup pass. Merged main is `c2540d5bc2dffb2be14d86bc2f28362d0520c834`.

The session polling ownership candidate is assembled from 16 frozen, hash-verified files on that main. Its types and builds pass, but enabled acceptance has **39 passes and one failure**: concurrent editor completion requests both returned 400 where the newest version must succeed. The author is investigating; no PR or green claim follows from the clean source review. The full suite is still running at this checkpoint.

Remote publication protocol and durable origin custody are in implementation. This is not yet the DevBox → Mac publication → DevBox activation round trip. Shared UI still awaits Fable's quota reset and its outstanding accessibility correction and visual checks. Paired native execution and the other previously recorded acceptance gaps remain open. EFF-01–03 remain the only closed retained tickets; these merges do not close CB-02 or EFF-04.

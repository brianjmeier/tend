# Safe-to-install review: alpha.16 → alpha.18

**Latest verdict: alpha.18 installed successfully after PR #116. Local and remote daemons reached ready, and normal shell relaunch passed. The pre-existing Pull Requests context import failure remains.**

The alpha.17 failure and rollback below are the historical first attempt;
the alpha.18 acceptance at the end supersedes its install verdict.

Requested scope: commit existing work, pull and push main, compare it with the
installed application, and install if the review passes.

## Candidate and baseline

Installed `/Applications/Tend.app` and live Mac daemon both report
`0.0.1-alpha.16`. The source comparison uses `bceab4ee`, the alpha.16 version
commit; the installed bundle has no source-commit receipt, so that mapping is
version-based rather than a proof of byte-identical source.

Local search/command-center/sidebar work was committed as `b46dd723`; remote
main through `b83ce2ab` was merged as `669a4eb5`. The remote additions cover
persistent diagnostics, error ownership, connection deadlines/recovery, build
ordering, state schema migration/quarantine, shared runtime/native helpers,
fault-injection coverage, and chat URL linking.

## Findings and decisions

1. **Install blocker resolved:** main still used the installed alpha.16 identity
   despite changes to state and connection behavior. Advance the protocol build
   identity, desktop version, Cargo version and lockfile together to alpha.17.
   Otherwise the daemon handshake could retain old code under the new UI.
2. **Rollback requires state:** this build writes schema version 1. Preserve the
   old app and local/remote state documents before cutover. An old executable
   alone is not a safe rollback after new writes; restoring a snapshot would
   discard later changes and must be deliberate.
3. **Migration evidence:** the actual local document and a private read-only copy
   of dev-brian's document pass migration and encode/decode round trips. The
   remote copy contains three contexts, 19 live records and 17 archived records;
   every live and archived session record survives byte-value-equivalent.
   Decoder normalization changes inbox/invocation representations, not those
   session records. This is an offline decoder proof, not yet a live upgrade.
4. **Native test timing:** the heartbeat harness once observed a tolerated
   `HeartbeatMissed` state where it expected `Connected` during concurrent
   validation. Its isolated rerun passed all six cases. This remains a test
   timing sensitivity, recorded rather than silently counted as a first-pass
   clean suite.

5. **Validation fixes:** the desktop reconnect fixture hard-coded alpha.16;
   it now uses `TEND_BUILD_ID` (74 client tests pass). The Unix forward helper
   crashed reproducibly on SIGUSR1. A minimal Bun 1.4.2 process with only a
   signal handler reproduces the crash, independent of Tend sockets. Stdin
   cancel/install commands now exercise the same forwarding lifecycle; real
   SIGKILL still tests master death. All four real-socket cases pass; eight
   optional OpenSSH/soak cases skip. Both fixes are committed as `d4ac55c8`.

The source/tests did not expose the installed-shell startup failure subsequently found below.
No authored configuration edits, dependencies, phone packages, or relay
publication are part of this install.

## Verification

- Pre-merge type checks and 495 shell/kit tests passed.
- Merged core/UI/example types and dependency/runtime ownership gates passed.
- Desktop, mobile web, Mac sidecar, Linux artifact and signed app build passed;
  deep strict code-signature verification passed. Local signing is ad hoc,
  matching the development installation workflow; no notarization claimed.
- Native library: 157 passed, one opt-in test ignored. Fault harness: six passed
  on isolated rerun. Native interop: 14 passed; release-version: two passed.
- Release version consistency passed. The actual packaged Mac daemon became
  alpha.17 ready and drained with exit 0 in a disposable local environment.
  Initial smoke attempts used incomplete launch arguments and were correctly
  refused; the successful run used the shell's complete local launch contract.
- Full Bun run: 4,934 passed, 108 conditional skips, two failures, 28,290
  assertions across 405 files (980.64 seconds). The only failures were the
  hard-coded build fixture and SIGUSR1 helper above; their complete affected
  suites pass after the fixes (74 desktop client tests and four real-socket
  cases). The full suite was not repeated after these test-only changes.
- Final core types, boundaries and runtime ownership pass after the test fixes.
- Pre-install decision was GO for a backed-up attempt, then superseded by the
  live failure below. Passing source and isolated daemon checks did not prove
  the packaged shell's normal launch path.

Cloudflare-runtime tests require an unavailable Wrangler binary; real device,
Linux-only opt-in and extended soak coverage are not implied by local gates.

## Installed acceptance and rollback

The signed alpha.17 bundle was swapped into `/Applications/Tend.app` with the
prior bundle retained. The app opened but remained at **daemon lost**, with
Retry disabled. The daily-driver Unix socket refused connections, no daily
alpha.17 daemon process appeared, and no `daemon.log` was created. A native
process sample did not establish the cause. The updated LaunchAgent plist
existed, but launchd reported no loaded Tend job. This is a release-blocking
normal-launch failure; the isolated daemon smoke does not override it.

The prior alpha.16 bundle was restored and its signature/version verified.
The restored shell promptly spawned its normal daily-driver daemon, unlike the
candidate. The local state still had no schema envelope (version 0), so no
state snapshot was restored. The remote alpha.16 daemon was not replaced. The restored local health probe
reported alpha.16 ready (instance `d24aa877-d6b5-4ee8-b12e-8d14329b998b`).
Computer Use verified Profile, Pull Requests, Shells and Workers returned,
with the existing Worker workspace and file tree displayed.

Retained evidence and recovery files are under
`.cache/install-backups/20260910-alpha16/`: failed alpha.17 bundle, local and
remote pre-upgrade state documents, settings, and prior remote health. They
are private/ignored and are not part of the pushed review.

Open question: why the alpha.17 shell fails to spawn/activate the daemon in
this installed environment. Reproduce the packaged shell startup against an
isolated profile and add a regression before another daily-driver attempt.
Do not infer a production fix from the unit-test and daemon-only passes.

## Follow-up startup investigation

The install remains **NO-GO**. No production fix or second installation was
attempted during this investigation; the failure's root cause is still unknown.

Additional evidence:

- The standard isolated debug preview built successfully and reached “No
  contexts yet” with an alpha.17 daemon. Its owned app-data directory was
  removed after stopping it; the staged bundle and evidence remain under
  `/private/tmp/tend-preview-NQ4Jw9`.
- The exact packaged release daemon reached alpha.17 `ready` when launched
  by a disposable launchd job, using the shell's complete argument contract,
  private state, `KeepAlive`, and the new stdout/stderr log settings. Bootstrap
  and cleanup both returned exit 0. Evidence remains under
  `/private/tmp/tend-launchd-research-zBFi5j`.
- Running that experiment inside the command sandbox instead returned
  launchctl exit 5 and no registered job. The unrestricted experiment passed.
  This is an experiment-environment difference, **not evidence that the
  installed app suffered the same restriction**.
- Tauri 2.11.5's command deserializer explicitly accepts a missing optional
  argument. Omitting `retry: Option<bool>` is therefore not a supported
  explanation for the failure.

These results narrow the investigation, but do not reproduce the installed
upgrade. In particular, the preview's debug build skips `refresh_launch_agent`;
passing it cannot certify release startup. A unique bundle identifier alone
also does not isolate a release preview: `LaunchAgent::new` still uses the
daily-driver service label and home-directory plist location.

### Concrete path to a verified fix

1. Preserve actionable native startup diagnostics. The launchctl wrapper
   currently discards stderr and collapses every error to a boolean. Record
   command kind, exit status, and bounded error text, together with the
   selected daemon owner and the health-probe/lock decision. Record these
   before daemon startup so a missing daemon log does not erase the evidence.
2. Add an explicitly isolated release-preview configuration covering both
   app data and the launchd label/plist. Exercise the release shell itself,
   including replacement of an existing job and fallback after bootstrap
   failure. Keep the production identifier's service label stable.
3. Reproduce the failing transition with that instrumentation, then add a
   behavior regression for the observed failure and implement its fix. Do
   not blindly add a second shell-owned daemon when launchd may still own
   one. Verify that a startup failure reaches an actionable Retry state.
4. Require packaged release-shell acceptance before another backed-up
   daily-driver upgrade. A daemon-only smoke or debug-preview pass is
   insufficient for this blocker.

Open questions: did the failed shell select launchd or shell ownership; did
its socket probe report ambiguity or a live lock; and why did Retry remain
unusable? The failed run did not retain enough native diagnostics to choose
among those explanations. This investigation changes only this review.

### Independent review of the diagnosis

A fresh subagent review found that a launchctl failure alone cannot explain
the observed outcome: activation failure selects shell ownership, which
should still attempt a direct daemon spawn. The original accessibility
capture also retained the exact tooltip: “Tend’s local service could not be
reached. Retry to reconnect.” That sentence is emitted by the renderer when
it decodes a completed native bootstrap with daemon status `unavailable`.
This substantially weakens the unresolved-IPC hypothesis.

The next trace should therefore prioritize the native health-probe result
and selected ensure action. An ambiguous probe directly returns unavailable;
the probe currently combines non-refused socket errors, HTTP errors and
invalid health identity into that result. A later external refused-socket
check does not establish what the shell observed during bootstrap. Direct
spawn failure combined with failure to open the log is another possible
explanation. A live lock alone instead returns `spawned`, so it fits the
captured sentence less well. None of these is yet a confirmed cause.

### App-copy cleanup requested by Brian

Removed 38 redundant Tend app bundles from Applications, build caches, and
temporary directories. The retained bundles are `/Applications/Tend.app`
(alpha.16) and `/private/tmp/tend-preview-NQ4Jw9/Tend Preview.app` (alpha.17).
This supersedes references above to retained failed/backup app bundles: those
copies were removed. State backups, source, and diagnostic evidence remain.
The retained preview's isolated settings were restored to its disposable
contexts directory so it remains safe to open.

### Root cause found: launchd bootout race

The install remains **NO-GO** until the fix below ships and a packaged
release-shell acceptance passes. The cause is now known from launchd's own
log (`/usr/bin/log show`, process `launchd`/`launchctl`, 15:31–15:35) and a
reproduction with a disposable agent.

Timeline of the alpha.17 shell (`tend-native[6237]`, 15:31:39.225 → 15:33:58.670):

1. 15:31:39.993 `launchctl print` — the alpha.16 job was loaded.
2. 15:31:39.996 `launchctl bootout` — launchd sent SIGTERM to daemon 24196 and
   scheduled SIGKILL for 5 s later.
3. 15:31:39.998 `launchctl print` — 2 ms after the bootout, the SIGTERMed
   service was still registered, so print succeeded. The shell read that as
   "launchd still owns the job" and returned `ActiveStale`; no `bootstrap`
   was ever issued.
4. 15:31:40.038 daemon 24196 exited (exit 1) and launchd removed the service.
   From here nothing owned the daemon: the launchd job was gone and the shell
   had selected launchd ownership, whose ensure path never spawns.
5. No further launchctl call came from the shell for the rest of its life.
   The 15:32:00 `print` and 15:33:25 `print-disabled` were external
   diagnostics.

The bootstrap tooltip (`unavailable`) follows: the ensure probe ran while the
old daemon was draining, its socket accepted but did not answer, and an
ambiguous probe returns `Fail`. The renderer schedules no automatic recovery
after a first-bootstrap `unavailable`, so the state held. Retry was almost
certainly usable: the banner sits outside the inert region, but inside
`<main aria-disabled>`, which is what the accessibility capture reported as
"disabled". It was never pressed; a press would have re-run the launch-agent
refresh and, with the job gone, bootstrapped it.

Reproduction (disposable label, program trapping TERM then sleeping 1 s):
`bootout` returned in 5 ms with exit 0; `print` 8 ms later still exit 0;
`bootstrap` of the same label 12 ms later failed with exit 5
"Input/output error"; `print` first failed at 1.6 s; `bootstrap` then
succeeded. This is a second, distinct way to get exit 5 from `bootstrap`.
The earlier sandboxed experiment above used fresh, unique labels
(`dev.tend.research.25575`, then `dev.tend.research.25738` unrestricted), so
no draining job was involved there; its exit 5 remains an
experiment-environment difference, as recorded.

Why alpha.16 never hit it: reopening alpha.16 found the applied document
unchanged and skipped the bootout. alpha.17 changed the plist (log paths),
which forced the first bootout-then-bootstrap of a live job this code has
performed on the daily driver.

Fix and regression: `launch_agent.rs` no longer reads a job that is still
printable right after `bootout` as launchd keeping ownership. It reads what
`launchctl print` reports: the job gone (bootstrap now), `state = SIGTERMed`
with the old pid (launchd accepted the handover and is retiring the first
owner; wait for launchd to remove it, and override with one
`launchctl kill SIGKILL <service>` only if the job outlives launchd's own
5 s escalation; the signal goes through launchd, never a raw pid), or still `running` (the
bootout was refused; launchd holds the first owner, the shell keeps
`ActiveStale` and writes a note naming the held pid to daemon.log). No
timing constant of ours decides the outcome. The bootstrap and settings
commands that may wait now run on Tauri's async pool, off the main thread,
still serialized by the lifecycle gate. The launchd fixture models a
draining bootout with EIO on bootstrap, and
`a_job_still_draining_after_bootout_is_replaced_once_launchd_lets_go` plus
a `print` parsing test cover it; the ignored real-launchd disposable-agent
test also passes through the new path.
Follow-ups still open from the plan above: bounded launchctl diagnostics
(step 1), the ensure path treating a refused/ambiguous probe right after a
replacement as startup in flight rather than `Fail` (step 3), and a packaged
release-shell acceptance before any daily-driver upgrade (step 4).

## Alpha.18 installed acceptance after PR #116

PR #116 was merged with both reviewed commits, including `ac539278`'s
background command dispatch, service-targeted escalation, and corrected
investigation record. Main was pulled while retaining the existing agent
guidance commit. The corrected candidate uses a fresh alpha.18 identity,
recorded in `f44f3589`, to distinguish it from the failed alpha.17 app and
the separate debug preview.

Verification on the merged alpha.18 source:

- Core, UI, and example type checks passed, as did dependency and daemon
  runtime ownership gates.
- Desktop client and wire-contract tests: 75 passed.
- Native library: 159 passed, two opt-in tests ignored. Native interop:
  14 passed. Release-version tests: two passed. The two real-launchd tests
  and two lifecycle tests also passed during the preceding review of
  `ac539278`; these are not claimed as another alpha.18 run.
- Desktop/mobile web, Mac sidecar, Linux artifact, and release app build
  passed. The packaged app passed deep strict signature verification.
- The actual packaged alpha.18 daemon reached ready with disposable state
  and shut down with exit 0. The full Bun suite was not repeated; its prior
  results and resolved failures remain recorded above.

The installed alpha.16 shell was quit and the verified alpha.18 app swapped
into `/Applications/Tend.app`. The existing launchd job transitioned from
pid 9929 to pid 91491. The new daemon reached alpha.18 ready with instance
`ab2a623d-179d-40b6-bcf3-d17a197fa94a`, and `launchctl print` showed the
service running. The local state migrated from schema 0 to 1. This exercised
the installed release-shell path that the first attempt failed.

Ordinary provisioning upgraded dev-brian to alpha.18 ready, instance
`7d33e9ce-1938-4aef-b6c7-a617f648dfd8`, and migrated its state to schema 1.
The post-upgrade snapshot retained all 19 live session IDs and all 17
archived records; the archived records were value-identical. Live records
had normal run/token/activity changes from daemon reconciliation.
Computer Use verified the existing Worker workspace, file tree, and boards
returned. Quitting and reopening the shell preserved the same ready local
daemon instance, proving launchd ownership survives a normal shell relaunch.

The remote connection briefly reconnected during acceptance, then recovered.
Its captured log includes a source-publication relay transport failure.
The Pull Requests context still reports that `internal/pr-search.ts` imports
`../../../lib/search-fields` outside its context root. That same error was
visible on alpha.16 before the swap; no authored configuration was edited.
Startup acceptance does not claim to resolve those separate issues.

Recovery evidence is private under
`.cache/install-backups/20260910-alpha18-retry/`: a compressed alpha.16 app
archive, fresh local/remote pre-upgrade state documents, settings, launchd
before/after status, remote post-upgrade state and health, and diagnostic
export. Only the installed alpha.18 app and the isolated alpha.17 preview
are retained as app bundles; temporary build and rollback app copies were
removed after acceptance.

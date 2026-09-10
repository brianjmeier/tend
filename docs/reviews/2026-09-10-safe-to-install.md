# Safe-to-install review: alpha.16 → alpha.17

**Final verdict: NO-GO. The candidate failed live installed startup and was rolled back to alpha.16.**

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

# Alpha.52 stable workday checkpoint — 2026-09-28

Alpha.52 is the installed Mac and dev-brian build for Brian's next workday.
This checkpoint is a pause on builds and installs, not a claim that the public
alpha launch gates are complete. GitHub main carries the installed production
source at `c44a4b34e`; later main changes at this checkpoint are documentation
only. Draft PR #395 remains on hold, and Day was not migrated into ai-sharing.

## Local release gate

| Proof | Result |
| --- | --- |
| Complete five-shard local suite on the fixed alpha.52 tree | 9,521 pass, 0 fail, 139 skip, 18 todo across 634 files; 845.0 seconds |
| Separate packaged gate | 169 pass, 0 fail, 11 platform/environment skip |
| Native Rust suite | 221 pass, 0 fail; 3 deliberately ignored |
| Type and architecture boundaries | `bun run check-types` and `bun run check-deps` pass |
| Build | Desktop, mobile, sidecar and Tauri app bundle pass; bundle reports `0.0.1-alpha.52` and passes strict deep ad hoc signature verification |
| CI service | Local only; GitHub Actions has no available billing credits |

The first complete alpha.52 run exposed two test liveness assumptions: a
five-second daemon health poll and a remote publication fixture that treated a
temporary machine-channel deadline as final. The reviewed test-only repairs
preserved health and exact activation assertions. The second complete run above
passed with all five shards competing. The 845-second wall clock is still above
REL-02's seven-minute target.

## Installed and remote QA

- The Mac's installed `/Applications/Tend.app` and local daemon both report
  alpha.52; local `/v1/health` remains `ready`. The app has been left on Home
  with the existing Shell and Worker tabs intact.
- After Brian performed interactive Google Cloud IAP reauthentication, a
  noninteractive SSH probe reached dev-brian. Tend automatically brought its
  persistent systemd user service to alpha.52; remote health is `ready` with
  an artifact generation, and the service is active/running.
- A guarded reload applied the exact pending authored Workers source
  fingerprint. Workers retained 12 visible sessions before and after; all six
  station frames are clear and no station has a pending source version.
- The remote `tree-index.ts` SHA-256 matches the reviewed ai-sharing source.
  One read-only `filesIndex` call through the installed Mac and dev-brian
  returned 3,884 rows: 411 folders and 3,473 files. It reported
  `byte-limit`, the explicit bounded-walk partial reason.
- Computer use rendered Home, Settings, Workers and one existing Shell terminal.
  The Shell attached and showed a prompt without input or process changes.
  The computer-use auto-review rejected opening an existing Worker's region
  picker with `JavaScript execution did not receive approval`; therefore the
  installed file-tree search UI was not visually proven. No terminal paste,
  copy, ANSI/truecolor comparison, new Worker prompt or active-turn resume was
  attempted on the daily driver.
- ai-sharing main is clean after `67de234bb` mirrored the 16 reviewed Workers
  source paths and `db9442313` committed the separate Layagrep docs/permission
  edit. Day source was excluded.

The private rollback at `/private/tmp/tend-alpha52-rollback.D2uPkL/` holds a
verified alpha.51 app and checksummed stopped-state archives. The prior app
also remains at `/Applications/.Tend-alpha51-held-D2uPkL.app`. Keep those
receipts until the workday version has proved itself.

## Not shipped and not proved

- Reviewed future work is preserved off main: the Board A11 receipt proposal
  at `codex/alpha53-bd61-receipt-proposal` (`2c69ee206`), the AL-07
  real-VM argv finding at `codex/alpha53-al07-vm-custody` (`67b7d4828`),
  and the DK-29 file-create candidate at
  `codex/alpha53-dk29-file-create` (`2f1ed3557`). No PR was opened for
  these branches. None was merged, built for the daily driver, or installed.
- DK-27 terminal clipboard, bracketed paste and program color behavior passed
  the UI shard, but lack an installed input/copy comparison. DK-28's agent
  terminal launcher remains closed because cwd binding and durable child
  custody are unresolved.
- DK-29's folder-aware index is installed and reached dev-brian. File creation,
  folder creation, rename, arbitrary full-path grants and the visual file
  explorer gate remain open. The isolated file-create branch is file-only,
  binds the displayed root path through admission and uses point-in-time
  inode checks. Post-open failures may leave an empty file; folder creation
  and rename still lack a safe identity contract. This branch is for a later
  release, not this workday build.
- BD-61's one-step hand Undo for converted Mermaid is an isolated A11 receipt
  proposal, not wired into the daemon or UI. Physical iPad/Pencil proof and
  full native Mermaid coverage remain open.
- The local AL-07 Linux gate passed three disposable filesystem cases.
  A later real SSH/systemd VM attempt found an exact compiled Bun argv mismatch
  and then a transaction-lock inspection stall before staging. The VM and keys
  were removed. No live N→N+1 turn/mail/idle, offline convergence, rollback or
  signed OTA acceptance can be claimed from it. The candidate fix remains
  isolated and must not change this installed alpha.52 build.
- The public managed Workers/PRs/Tunnels set, complete Station terminology
  migration, two-device Worker chooser, current MCP harness coverage and signed
  public update channel remain alpha work. Brian's review choices A-02, A-04,
  A-06, A-10, A-11, A-12 and A-13 remain proposals in
  [choices-for-brian](../choices-for-brian.md).

For the broader 288-ID split, see [inventory](../inventory-2026-09-26.csv) and
[progress](../progress-2026-09-27.md). The next implementation session should
first address the remote transaction-lock blocker and the Board A11 decision,
then resume stock station and device/MCP launch gates from the alpha ledger.

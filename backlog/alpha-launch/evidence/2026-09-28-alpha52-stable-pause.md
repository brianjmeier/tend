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
  An initial computer-use auto-review rejected opening an existing Worker's
  region picker with `JavaScript execution did not receive approval`. A later
  explicit E2E retry was allowed and proved folder-name search and browsing.
  No terminal paste, copy, ANSI/truecolor comparison, new Worker prompt or
  active-turn resume was attempted on the daily driver.
- ai-sharing main is clean after `67de234bb` mirrored the 16 reviewed Workers
  source paths and `db9442313` committed the separate Layagrep docs/permission
  edit. Day source was excluded.

The private rollback at `/private/tmp/tend-alpha52-rollback.D2uPkL/` holds a
verified alpha.51 app and checksummed stopped-state archives. The prior app
also remains at `/Applications/.Tend-alpha51-held-D2uPkL.app`. Keep those
receipts until the workday version has proved itself.

## Follow-up installed computer-use E2E

Brian asked for a second app-level check before using Tend for work. The
installed window opened visually, and Settings → Updates reported
`0.0.1-alpha.52`. Home, Backlog, Pull Requests, Retrospective, Shells and
Workers rendered; the latter four showed their existing content without any
new session or prompt. Tunnels rendered but reported missing tunnel
configuration and an SSH hostname failure with no tunnel up, matching the
known AL-01 personal-source setup gap. One PR row carried a stale fix-start
error banner; this observation was not diagnosed as an alpha.52 regression.

A resting Worker desk showed its Conversation and Revive controls. The region
picker opened on this retry; a harmless `docs` folder-name search returned a
folder and browsing opened its listing. No file contents were opened. The
Board region rendered its canvas, zoom controls and drawing toolbar without
edits. Session Rename opened from the row menu without clicking through into
chat, and title double-click opened its inline editor; both were canceled.

An existing Shell session was still marked live by the daemon but its
attachment initially displayed `closed · dev-brian`. One UI Retry went
through `opening` and restored visible terminal output and a prompt; no input
was sent. This proves reattachment on that instance, not the DK-27 clipboard,
paste, or ANSI/color contract.

The user-scoped `sessions.agentInfo` read for a stopped Pi Worker returned
33 fresh, selectable cached LiteLLM models. Fireworks
`global/deepseek-v4-1-flash` cost $0.22 in / $0.66 out per million tokens;
Venice `us/deepseek-v4-1-flash` cost $0.375 in / $1.50 out. The read uses
the authored public cache and did not invoke its credential refresh.
The New Worker intake offered Pi, Claude Code, Codex and OpenCode, but its
Model field was free text for both Pi and OpenCode, without catalog suggestions;
that intake behavior is a separate choice from the chat-menu bug.
However, eight distinct existing Pi Worker desks showed the provider switch
and no current-model/Model-menu button. Since only five of the 12 Pi sessions
lack a recorded model, this is a reproducible UI exposure gap. [CH-11](../../chat-surface/issues/11-resting-model-catalog-visible.md)
owns the installed menu proof and fix. No model was changed.

Brian approved one disposable OpenCode Go Worker start for a fresh `tend`
clone on dev-brian. Computer use preflight confirmed OpenCode,
`main · fresh clone`, and `opencode-go/gpt-5.6-luna` in the intake. The
single Start worker submission refused before creating a session:
`Unknown or disallowed configured model. Call actions.workers.models and use
its exact id.` A read-only call to that action returned 33 Pi LiteLLM models
and no `opencode-go/` route. The Workers roster remained 12, so there was
nothing to archive. Intake was canceled; no retry or alternate model was
sent. [AG-05](../../cli-first-citizen/issues/05-worker-model-admission-selected-program.md)
owns the selected-program admission fix and repeat E2E proof.

The app was left on Home with existing tabs intact. No settings, files,
sessions, models or remote processes were changed during computer-use QA.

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

For the current 290-ID split (288 reconciled plus CH-11 and AG-05), see
[inventory](../inventory-2026-09-26.csv) and
[progress](../progress-2026-09-27.md). The next implementation session should
first address the remote transaction-lock blocker and the Board A11 decision,
then resume stock station and device/MCP launch gates from the alpha ledger.

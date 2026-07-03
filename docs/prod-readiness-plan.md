# Pi Contexts Terrarium Production Readiness Plan

Date: 2026-06-17

> **Update (2026-06-24): Browser Bridge removed.** The Browser Bridge / SSH-tunnel
> / local-browser-CDP feature was removed from the contexts package wholesale
> (panel, `contexts_browser_monitor_*` commands, `contexts_browser.rs`, tunnel/CDP
> config). The Browser Bridge / tunnel / CDP acceptance items, decisions, and
> notes across the workstreams below are obsolete and kept for history.

## Goal

Make the Pi-only Terrarium/Contexts app reliable enough for daily use across a
local laptop app, remote devbox Pi runtime, visible context sessions, file
transfer, browser tunnels, review surfaces, and durable monitor automation.

## Workstreams

### 1. Checkpoint Current Slice

Owner: main session

Goal: keep the current file-browser/file-preview slice clean, committed, and
pushed before widening the implementation.

Acceptance:

- [x] Worktree has no accidental artifacts.
- [x] `npm run check` passes.
- [x] Browser smoke covers root browse, search, and preview.
- [x] Commit and push record the exact scope and caveats.

### 2. Fresh-Machine Install Proof

Owner: install/packaging subagent

Goal: prove another machine can bootstrap the same Pi setup and app without
manual package spelunking.

Acceptance:

- [x] Setup script has prerun diagnostics for required runtimes.
- [x] Dry-run output explains exact install/link actions.
- [~] Idempotent reruns do not damage existing config.
- [ ] Fresh profile or clean-machine run is documented with evidence.

Current slice:

- [x] `scripts/setup-machine.sh --prerun` validates commands, the package
  manifest, and link targets before mutating.
- [x] Correct symlinks are reported as `Link OK` and left untouched; blocked
  non-symlink targets are reported before install work proceeds.
- [ ] Real fresh-machine execution and backup/rollback for blocked paths remain.

### 3. Real Remote Devbox E2E

Owner: main session after checkpoint

Goal: prove the actual local-app plus remote-Pi path, not only mocked command
contracts.

Acceptance:

- [ ] Board loads remote Pi context state.
- [ ] Working Context starts against a selected branch.
- [ ] Enter, detach, reattach keeps the Pi session alive.
- [ ] Local file upload lands in the remote workspace and sends refs.
- [ ] Remote file list/preview and diff preview work.
- [ ] Browser Bridge forwards the remote app and reverse CDP endpoint.

Current slice:

- [x] `docs/remote-devbox-e2e.md` defines the manual remote smoke run and the
  expected evidence for every acceptance item.
- [x] `scripts/smoke-remote-devbox.mjs` validates the operator config, browser
  monitor ports, and writes a per-run evidence checklist.
- [x] Default operator profile is confirmed: `dev-brian`, `~/.pi/tend`,
  remote app port `3000`, local app port `33000`, local browser CDP `9222`,
  and remote CDP reverse port `39222`.
- [ ] Actual pass/fail evidence still requires Brian running against the real
  devbox; agents should not perform live devbox QC here.

### 4. Durable Monitor Automation

Owner: monitor automation subagent

Goal: make Reviewers/Babysit monitor code durable enough to survive restarts,
dedupe events, and route work into visible context sessions.

Current scout finding:

- The monitor foundation already exists in `agent/extensions/tend.ts`:
  monitor cursors, inbox-event `dedupeKey`/status/attempts, scheduler lock and
  backoff records, GitHub PR polling, Reviewers/Babysit event classification,
  route dispatch, and scheduler start/stop/status.
- The production gap is robustness, not invention: state writes are plain JSON,
  dedupe is scan-based, scheduler locks are not atomic compare-and-set leases,
  dispatch failures are not recorded per event, stuck routed events lack
  timeout recovery, and the Tauri app has no operator controls for monitor
  status/start/stop/tick/dispatch.

> **Update (2026-07-01):** the durability wave is live — route leases, attempt
> history, retry backoff, dead-letter + requeue, circuit breaker, and
> `recoverSchedulersOnStart` in `tend-inbox-events.ts` + `tend.ts`, pinned by
> `tend-monitor-durability.test.mjs`. This pass also closed the stuck-route
> timeout (aged reclaim + reclaim cap), terminal-session reconciliation during
> reclaim, and the mid-run disabled-monitor gate. Operator controls ride
> `tend_monitor_runtime`; the board renders scheduler status + health.

Acceptance:

- [ ] Durable cursors per monitor/source.
- [x] Route attempts are recorded with status, retry count, and error reason.
- [x] Locks prevent duplicate route work.
- [x] Superseded events are reconciled against session lifecycle.
- [x] Scheduler status is visible in board/app state.

Implementation slices:

- [ ] Monitor core test harness for cursor advancement, reviewer/babysit
  classification, dedupe keys, and sample events.
- [x] Atomic JSON writes plus durable dedupe claims/indexes.
- [x] Route attempt history, per-event leases, retry backoff, and stuck-route
  recovery.
- [x] Scheduler restart recovery for expired locks, disabled monitors, working
  hours, and dispatch-failure backoff.
- [x] Tauri/app monitor operator commands and board visibility.

Decision:

- Use `autossh` for Browser Bridge SSH tunnel supervision, where it fits the
  problem exactly. Do not use it as the route lease/retry primitive: context
  route leases need durable event/job state with claim ownership, expiry,
  attempt history, and backoff timestamps.

### 5. Review Workflow Maturity

Owner: future review UI worker

Goal: move from local approve/reject records to a useful human-gated review
surface.

Acceptance:

- [x] File-by-file diff viewer supports changed-file navigation.
- [~] Review annotations/comments are locally draftable.
- [x] GitHub posting remains blocked until explicit human approval.
- [x] Review decisions are linked to exact diff hashes and session IDs.
- [ ] Reject/revert behavior is checkpoint-aware.

Current slice:

- [x] Diff previews now include stable file anchors, preview paths, change
  counts, first changed line metadata, and source navigation summaries.
- [x] Review preview data now carries a human-gated `reviewGate` contract for
  local drafts and explicit approval before GitHub posting.
- [ ] The app still needs an actual annotation editor/comment composer.

### 6. Runtime Recovery

Owner: runtime recovery subagent

Goal: make stale sessions, SSH disconnects, app restarts, and tunnel failures
recoverable without guessing.

Acceptance:

- [~] Terminal attach reports stale/missing Pi process separately from bad
  session files.
- [x] Reattach can replay available scrollback and restart only when allowed.
- [ ] Browser Bridge status detects dead child processes.
- [ ] Tunnel start failures preserve useful stderr/status for the UI.
- [ ] Explicit close remains the only user action that stops a session.

Current slice:

- [x] Browser Bridge supports a typed tunnel supervisor: plain `ssh` or
  foreground app-owned `autossh -M 0`.

### 7. Security Hardening

Owner: security subagent

Goal: threat-model the local-app/remote-devbox boundary and close high-risk
gaps before daily use.

Current scout finding:

- High: sensitive native commands currently trust renderer-supplied
  session/workspace/transport data. File list/preview, upload, review decisions,
  and terminal attach should accept a session ID plus relative args and rehydrate
  canonical session/workspace/transport from trusted context state.
- High: Browser Bridge allows raw `ProxyCommand`, `sshCommand`, and browser
  command overrides. These should become typed, allowlisted connection/browser
  profiles rather than renderer-controlled executable strings.
- High: Browser CDP is powerful. The app should use ephemeral profiles by
  default, own/kill managed browser processes, and avoid leaving raw forwarded
  CDP active longer than intended.
- High: the permission profile and PR tools surface are too broad for reviewer
  contexts. Read-only PR inspection must be split from mutation, with explicit
  human approval tokens for writes.
- Medium: SSH option validation is duplicated across modules. A shared SSH spec
  builder should centralize target/options policy and reject unsafe prod values.
- Medium: uploads need stronger source authority, size caps, timeout/cancel
  budgets, and no-follow/exclusive remote writes.
- Medium-low: bootstrap package installs are mutable. Production packaging needs
  pinned package versions, lockfiles, backups, and rollback.

Acceptance:

- [ ] SSH command construction and options have a documented allowlist.
- [x] File list/preview/upload reject traversal, symlinks, and unsafe targets.
- [x] Drag/drop files are inert workspace-relative references.
- [~] Permission checker context cannot be expanded by untrusted content.
- [x] PR tools routes distinguish read-only inspection from mutation.
- [~] Package install surface is documented with trust assumptions.

Implementation slices:

- [~] Backend authority: sensitive commands accept `sessionId` plus relative
  args, reload canonical state, and reject forged workspace/session/transport
  input.
- [ ] SSH/Browser Bridge profile hardening: replace raw command overrides with
  typed profiles and a shared SSH spec builder.
- [ ] Browser CDP containment: ephemeral profiles, owned browser process kill,
  expiry/consent, and safer broker/socket shape.
- [x] Permission/PR hardening: split read-only PR tools from write tools, remove
  reviewer wildcards, deny secrets and mutating `gh api`, require approval
  nonce for PR writes.
- [ ] Upload/file hardening: source tokens, size caps, timeout/cancel, and
  no-follow/exclusive remote write primitive.

### 8. Packaging

Owner: install/packaging subagent

Goal: ship a boring install/update/rollback path for the local app and Pi
config.

Acceptance:

- [x] `tend-app` can check/build/run without global Tauri CLI assumptions.
- [ ] Version/config migrations are explicit.
- [ ] Rollback path restores prior Pi config links/files.
- [ ] Build artifact/signing/update decision is documented.

### 9. CI And Smoke Coverage

Owner: main session plus future CI worker

Goal: make regressions obvious before syncing this into daily Pi/Terrarium
usage.

Acceptance:

- [x] `npm run check` is the local gate.
- [~] CI runs JS tests, Rust tests, and Rust check.
- [ ] Browser smoke has a committed mocked-Tauri harness or documented script.
- [x] Real remote smoke has a manual checklist with expected evidence.

Current slice:

- [x] `.github/workflows/check.yml` runs `npm run check` for pull requests,
  `main`, this experiment branch, and manual dispatches.
- [x] `src/remote-devbox-smoke.test.mjs` guards the remote smoke checklist so
  the required E2E flows stay present.
- [ ] The first GitHub Actions run still needs to prove the Linux Tauri
  dependency set on CI.

### 10. UI Polish

Owner: future UI worker

Goal: make the app feel like a deliberate Terrarium product, not a debug shell.

Acceptance:

- [x] Context cards show context-specific summaries without hardcoding context
  names in the app package.
- [~] Focused-session surface has clear hierarchy for terminal, files, diffs,
  uploads, and  browsermonitor .
- [ ] Mobile/narrow layout keeps controls readable.
- [ ] Loading, empty, blocked, and stale states are explicit.
- [ ] Visual QA uses screenshots or agent-browser snapshots.

## Delegation Outcomes

- Monitor automation scout completed: the monitor exists, but needs atomic writes,
  durable dedupe claims, route leases/attempts, scheduler recovery, and app
  operator controls.
- Security hardening scout completed: the highest-risk surface is renderer
  authority over native file/upload/review/terminal/browser commands.
- Runtime recovery worker completed: broken terminal writes now mark sessions
  exited, preserve `lastError`, and can restart on reattach when allowed.
- Fresh install/packaging worker completed: setup now validates package manifests
  before side effects and has dry-run/invalid-manifest tests.

## Completed Production Wave

- Workstreams 2 and 8: Kuhn completed the install/packaging proof slice for
  setup diagnostics, dry-run output, and idempotent symlink evidence; rollback
  remains.
- Workstreams 3 and 9: Huygens completed the reproducible remote-devbox E2E and CI
  or smoke harness slice.
- Workstream 4: Herschel completed the first durable monitor slice for atomic writes,
  dedupe claims, or route-attempt safety in `agent/extensions/tend.ts`.
- Workstreams 5 and 10: Erdos completed review workflow/UI polish without touching
  native command authority.
- Workstreams 6 and 7: Copernicus completed backend authority for upload,
  review, and terminal native commands; the main session completed PR
  write/tool permission hardening.

## Current Notes

- The workspace file browser is committed and pushed.
- Backend authority hardening now covers file list/preview, upload
  prepare/transfer, review prepare/snapshot/decide, and terminal attach: Tauri
  dispatch reloads context board state, requires the requested session to be
  focused, ignores renderer-supplied workspace/session paths, and uses canonical
  focused session records.
- PR write hardening is implemented for the current `pr-tools`/permission
  surface: mutating PR commands require a `PI_PR_TOOLS_WRITE_TOKEN` approval
  token, while global/reviewer permissions deny direct mutating bash routes and
  common secret reads.
- Browser Bridge commands still need the same backend-authority treatment as
  file/upload/review/terminal commands.
- Real prod readiness still needs Brian-run live devbox evidence, monitor route
  leases and retry recovery, and packaging rollback. No CI babysitting is
  currently needed for this slice.
- The app is usable as a developer preview; production readiness depends most
  on real remote E2E proof and durable monitor automation.
- Keep Pi as the only agent runtime. Monitor polling/dedupe/locks belong in
  deterministic code; `tool_code` and subagents should handle bounded actions.

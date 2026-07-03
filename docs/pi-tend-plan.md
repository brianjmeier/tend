# Pi-Only Terrarium / Contexts Plan

Date: 2026-06-16

> **Update (2026-06-24):** This is a historical design plan. The local browser
> tunnel / Browser Bridge / CDP feature described below (notably "Slice 4: Local
> Browser Tunnel" and the `contexts_browser.rs` build-log entries) was later
> removed from the contexts package wholesale. Those sections are kept for history.

## Intent

Build a fresh Pi-only version of Terrarium around the contexts and monitors
analogy.

This is not a second agent runtime. Pi remains the only agent engine. Terrarium
becomes the local Tauri product shell for seeing contexts, entering sessions,
moving files to remote workspaces, reviewing changed files, and driving a local
browser against tunneled devbox ports.

## Branch Strategy

- Create a new Terrarium branch for this experiment.
- The branch should not branch from Terrarium `main`.
- Seed the branch from the current `michiadas/pi` directory contents.
- Later pull selected Tauri/UI/Rust modules from the existing Terrarium app.
- Keep the first branch minimal enough that the Pi runtime remains obviously
  the source of truth.

Suggested branch name:

```text
codex/pi-contexts-terrarium
```

Because the current root worktree is dirty with active Pi changes, do not create
the branch until the Pi setup checkpoint is intentionally committed/synced or a
separate clean worktree is prepared.

## Product Shape

The app has one global board and visible context sessions.

- Contexts are durable workflow places backed by Pi context recipes.
- Sessions are visible cards inside contexts.
- Entering a session opens or attaches to the Pi session.
- Leaving a session should keep the Pi session alive unless the user explicitly
  closes it.
- Background sessions keep working while another session is focused.
- The focused session is global.
- Context board UI should read context-specific card sections from context config,
  not hardcode Reviewers/Babysit logic in the board package.

The app should feel like Terrarium, but the domain vocabulary should move from
habitats to contexts, monitors, inboxes, sources, sessions, runs, and source type.

## Reuse Map

### Keep From Pi

- `pi/agent/contexts/*.mjs`
  - Recipes as source of truth.
  - Working Context by default.
  - Reviewers Context with approval-gated review prompts.
  - Babysit PRs Context with configured CI job params.
  - Per-context board sections.
- `pi/agent/extensions/tend.ts`
  - Runtime registry, session lifecycle, shallow-clone isolation, monitors,
    inboxes, durable RPC, detach semantics, and params.
- `pi/agent/extensions/mcp-code-mode.ts`
  - Tool Code as typed workflow runner for bounded deterministic orchestration.
- `pi/agent/extensions/permission-bash.ts`
  - Allow/deny/checker permissions model.
- `pi/agent/extensions/subagent/`
  - Shared, isolated, and fork subagent workspaces.
- `pi/tools/tend*`
  - Useful current TUI behavior and state model, but likely replaced by Tauri UI.

### Keep From Terrarium

- `biome/src-tauri/src/ssh.rs`
  - SSH config, runner, remote workspace base, connection shape.
  - Keep `SshConnectionManager`, host alias parsing, and SSH argument builders.
    Rename public edge vocabulary from habitat IDs to context/session IDs.
- `biome/src-tauri/src/remote_path.rs`
  - Remote path parsing, listing, and shell quoting.
- `biome/src-tauri/src/remote_provision.rs`
  - Remote audit/provision pattern. Adapt from "engine bundle" to "Pi runtime
    setup/check" rather than copying sidecar assumptions.
- `biome/src-tauri/src/remote_execution.rs`
  - Coordinator pattern for remote readiness and connection cache. Rewrite this
    into a `PiSessionCoordinator`; do not keep the old remote engine websocket
    abstraction as runtime truth.
- `biome/src-tauri/src/workspace_manager.rs`
  - Shallow clone workspace isolation and branch selection.
- `biome/src-tauri/src/engine_terminal.rs`
  - Attach/open/close PTY lifecycle. This already models "leave the UI without
    killing the process"; only explicit close should stop the session.
- `biome/src-tauri/src/workspace_file.rs`
  - Safe workspace-relative writes with path traversal and symlink guards.
- `biome/src-tauri/src/engine_files.rs`
  - Workspace browse/search APIs for file picker and review surfaces.
- `biome/src-tauri/src/engine_review.rs`
  - Working-tree and branch-range diff preview.
- `biome/src-tauri/src/engine_vcs.rs`
  - Selected status/branch/changed-file primitives, not the entire old source
    control workflow.
- `biome/src-tauri/src/engine_checkpoints.rs`
  - Later checkpoint/revert primitives if Pi sessions need per-turn/session
    review points.
- `biome/src/app/components/RepositoryDiffPreviewPanel.tsx`
  - Simple diff preview UI.
- `biome/src/app/components/UnifiedDiffViewer.tsx` and
  `biome/src/diffs/unified-diff.ts`
  - First review UI copy set. Prefer this over `PierreDiffViewer` initially to
    avoid extra dependency drag.
- `biome/src/app/components/FullThreadReviewPanel.tsx`
  - File-by-file review panel patterns.
- `biome/src/app/components/InAppDiffEditorPanel.tsx`
  - In-app diff viewer shell.
- `biome/src/app/components/AgentComposer.tsx`
  - File reference picker pattern.
- `biome/src/app/components/WorkflowCanvas.tsx`
  - Current app composition and write-file wiring, only as a reference.

### Keep From ai-sharing

- `brian-setup/PLAYWRIGHT-TUNNEL.md`
  - Topology reference: local browser, remote app port, SSH forward/reverse
    tunnel.
- `brian-setup/scripts/start-playwright-browser-cdp.sh`
  - Local browser CDP launch pattern. Generalize away from Playwright naming.
- `brian-setup/scripts/start-playwright-ssh-tunnel.sh`
  - App-port local forward plus browser-CDP reverse tunnel.
- `brian-setup/scripts/drop-to-remote`
  - Local-file-to-devbox copy pattern. Generalize away from zellij drop-type
    semantics and make the destination a context session workspace.

### Avoid Or Delete In The Fresh Branch

- Terrarium sidecar/t3code engine as an agent engine.
- Habitat runtime packaging as the primary engine path.
- `sidecar.rs`, local `EngineProcessState`, `EngineDescriptorState`, and
  `start_local_engine` as runtime truth.
- `remote_provision`'s `REMOTE_ENGINE_*`, `upload-engine`, and
  `pnpm sidecar:build` assumptions.
- `habitat_runner.rs` and `habitat_runtime.rs` process orchestration.
- Old provider-agnostic engine abstractions when they obscure that Pi is the
  only execution engine.
- Playwright-specific names for the local browser tunnel. The concept is
  "local browser tunnel", not "Playwright".
- Zellij-specific file-drop behavior. The concept is "copy local file into
  selected remote session workspace".
- `PierreDiffViewer`, wholesale `AgentVcsToolbar`,
  wholesale `SourceControlWorkspaceDialog`, and `@t3tools/*` contracts in the
  first Pi review slice.

## Target Architecture

```text
Tauri app on laptop
  -> Pi runtime on devbox
     -> contexts registry and session records
     -> shallow-clone workspaces
     -> monitors poll source type systems
     -> visible Pi sessions do LLM work

Tauri app on laptop
  -> SSH tunnel manager
     -> local forward: devbox app port to laptop URL
     -> reverse forward: local browser CDP to devbox agent tools

Tauri app on laptop
  -> file transfer
     -> drag/drop local file
     -> copy over SSH/SCP/SFTP
     -> safe write into selected context session workspace
```

The board should poll or subscribe to Pi context state. The first implementation
can use file-backed state/RPC if that is fastest. A later implementation can
replace it with a small Pi monitor daemon or WebSocket surface.

## First Scoped Milestone

Deliver a runnable local Tauri app that can:

1. Show the context board from Pi context state.
2. Enter an existing context session and detach back to the board without killing
   that session.
3. Start a manual Working Context session.
4. Show session workspace path, state, and context-specific board summary fields.
5. Preview workspace diffs for a selected session.

Non-goals for the first milestone:

- Full monitor scheduler UI.
- Posting PR reviews.
- Rich file review approvals.
- Cross-machine binary installer polish.
- Replacing every current Pi TUI feature.

## Subagent Goals

### Remote/Devbox Reuse Scout

Goal: map exact Terrarium Rust modules for SSH, remote readiness, session
attachment, and shallow clone workspaces.

Output:

- Files/functions to copy first.
- Files/functions to avoid.
- Three implementation slices and tests.

### Tunnel/File Transfer Scout

Goal: design the local browser tunnel and drag/drop-to-session-workspace path.

Output:

- ai-sharing scripts to reuse/generalize.
- Tauri commands needed for browser launch, tunnel start/stop/status, and file
  upload.
- Security notes and three implementation slices/tests.

### Review UI Scout

Goal: map Terrarium review/diff/file components into a Pi session review
surface.

Output:

- Backend commands and renderer components to copy.
- Minimal dependency drag.
- Missing approve/reject/session handoff pieces and three slices/tests.

### Branch Skeleton Worker

Goal: after plan approval, create the fresh branch/worktree seeded from
`michiadas/pi`.

Owned files:

- Branch root scaffold.
- `README.md`.
- Initial `package.json` or workspace manifest.
- Tauri app placeholder only if needed for the next slice.

Rules:

- Do not branch from Terrarium `main`.
- Keep Pi runtime files recognizable and unmodified unless the branch needs
  path normalization.
- Do not copy old Terrarium sidecar engine code in this slice.

### Board/UI Worker

Goal: after skeleton exists, port the context board to Tauri using Terrarium UI
tokens/components.

Owned files:

- Board renderer components.
- Context/session card components.
- Focus/session navigation state.

Rules:

- Read `packages/ui/DESIGN.md` before touching UI.
- Context-specific board fields must come from context config, not hardcoded
  package logic.
- Keep the board usable without monitor scheduler UI.

## First TDD Slices

### Slice 1: Pi Context State Reader

Prove that the Tauri shell can load contexts, sessions, inbox events, and board
sections from a Pi state directory.

Tests:

- Reads a fixture with Working, Reviewers, and Babysit contexts.
- Preserves recipe-provided board sections.
- Rejects path traversal in configured state directory.

### Slice 2: Session Attach/Detach Contract

Prove that opening a session and returning to the board does not stop the
underlying Pi session.

Tests:

- Attach produces a focused session snapshot.
- Detach clears focus and leaves the session `running` or `waiting`.
- Close is the only action that marks the session closed.

### Slice 3: Remote Workspace Resolver

Prove that a session maps to a shallow clone workspace and branch.

Tests:

- Manual Working Context defaults to `main`.
- Reused clean workspace can refresh.
- Dirty/running workspace is preserved and marked instead of overwritten.

### Slice 4: Local Browser Tunnel

Prove that the app can represent and start the two tunnel legs.

Tests:

- Builds local app forward args.
- Builds browser-CDP reverse args.
- Refuses occupied ports before starting.
- Binds CDP and forwarded ports to `127.0.0.1`, never `0.0.0.0`.
- Uses Tauri-managed child process lifecycle instead of invisible `ssh -fN`.
- Uses neutral names such as `browserCdpPort` and `localAppPort`, not
  Playwright-prefixed config.

### Slice 5: Drag/Drop File To Session

Prove that a dropped local file is copied into the selected session workspace.

Tests:

- Uses workspace-relative destination.
- Rejects parent traversal and symlink targets.
- Supports binary files, not only UTF-8 text writes.
- Writes into a collision-safe inert path such as `uploads/<timestamp>-<name>`.
- Never writes to zellij drop directories or arbitrary remote paths.
- Records uploaded file path for the session composer.

### Slice 6: Session Diff Preview

Prove that the app can preview dirty workspace changes.

Tests:

- Clean repo shows empty working tree diff.
- Dirty repo shows changed file diff and stable hash.
- Optional base ref adds branch-range source.
- Non-repo directory returns a coded error.
- Large diffs are truncated with a stable hash over the shown text.

### Slice 7: Review Decision Model

Prove that approve/reject decisions are tied to the exact diff the user saw.

Tests:

- `approveSessionChanges(sessionId, expectedDiffHash)` rejects stale hashes.
- `rejectSessionChanges(sessionId, expectedDiffHash)` rejects stale hashes.
- Clean tree is a no-op with a durable decision record.
- Reject restores the workspace to the approved baseline or checkpoint.
- Approve records the decision before any later publish/merge behavior exists.

## Open Decisions

- Exact branch creation mechanics:
  - orphan branch in current repo, or separate worktree rooted at a clean
    directory.
- Whether the first app reads Pi file state directly or talks to a small Pi
  state server.
- Whether file transfer uses `scp` first or Tauri SSH/SFTP primitives.
- Whether tunnel management is script-backed first or native Rust first.
- How much of the existing Terrarium UI to copy before rebuilding from the
  contexts vocabulary.
- Whether GCP IAP/ProxyCommand should be first-class app config or delegated to
  SSH config aliases in the first milestone.

## Current Evidence

- `pi/README.md` already documents Pi install/bootstrap, contexts, detach,
  shallow clones, board config, permissions, subagents, and tool_code.
- `pi/agent/contexts/*.mjs` already defines Working, Reviewers, and Babysit PRs
  as code.
- Terrarium already has Rust-owned file, diff, browse/search, remote path,
  remote provision, SSH, and workspace manager modules.
- ai-sharing already has scripts proving the local-browser/remotely-running
  agent topology.

## Branch Progress

- `src/context-state-reader.mjs` implements the first board-state contract over
  Pi context state: contexts, sessions, focus, inboxes, inbox events, and
  recipe-owned board sections.
- `src/session-lifecycle.mjs` implements the first attach/detach/close contract:
  attach focuses one session and demotes the previous focused session; detach
  clears focus while preserving a running background session; close/archive are
  the only tested stop/end transitions.
- `src/workspace-resolver.mjs` implements the first workspace contract: manual
  contexts default to `main`, session IDs and workspace paths stay contained,
  clean reused workspaces can refresh, dirty/running workspaces are preserved,
  and failed refresh decisions block automatic start.
- `src/tunnel-spec.mjs` implements the first browser tunnel contract: local
  browser CDP launch args, app-port local forwarding, browser-CDP reverse
  forwarding, loopback-only bind addresses, occupied-port guards, and
  app-managed foreground SSH args instead of hidden `ssh -fN`.
- `src/workspace-upload.mjs` implements the first dropped-file contract:
  binary-safe copies into inert `uploads/` paths, collision-safe filenames,
  composer file references, and path/symlink/zellij-drop rejection.
- `src/review-diff-preview.mjs` mirrors the first Terrarium review contract:
  working-tree plus optional branch-range diff sources, stable hashes,
  truncation, per-file summaries, and safe git command planning.
- `src/tend-app-api.mjs` is the first app-facing command contract layer:
  load board state, enter/detach sessions, prepare manual workspaces, plan
  local uploads, prepare  browsermonitor s, and package review previews.
- `src/tend-command-contract.mjs` defines the first Tauri-facing command
  names and IPC-style envelopes: board load, enter/detach, manual workspace
  prep, review prep, upload prep, and  browsermonitor  prep. Names are `contexts_*`
  only, intentionally leaving old habitat/engine/sidecar vocabulary behind.
- `src-tauri/` and `app/` now contain the first runnable app shell scaffold:
  a static contexts board, Tauri `backend_status`/`contexts_command_names`/
  `tend_dispatch` commands, and a no-build renderer that uses
  `window.__TAURI__.core.invoke` through `app.withGlobalTauri`.
- The static renderer can focus a session from a context card and use the
  focused-session `Back to board` action to call `contexts_session_detach`,
  clearing focus while preserving the running Pi session.
- `src-tauri/src/tend_terminal.rs` ports Terrarium's keepalive PTY lifecycle
  into Contexts vocabulary: `contexts_session_terminal_attach` spawns
  `pi --session <piSessionFile>` in the session workspace, emits
  `contexts:session-terminal-output`, replays scrollback on reattach, accepts
  write/resize commands, and only stops the PTY through explicit terminal
  close. The static renderer now has a focused-session terminal panel wired to
  attach/write/output events.
- The same terminal attach command can run through an SSH PTY transport for the
  local-app/remote-devbox shape: pass `sshTarget` or `transport.target`, and the
  app spawns `ssh -tt <target>` with a quoted remote command that changes into
  the workspace and runs `pi --session <piSessionFile>`. The renderer can source
  that target from session state, board state, or
  `window.ISLANDS_TERMINAL_TRANSPORT`.
- The JS command harness lists the terminal commands as native-only so command
  discovery stays aligned without reintroducing the old Node monitor as a Tauri
  execution path.
- `src-tauri/src/tend_state.rs` ports `tend_board_get` to native Rust:
  app-ready board state, focused session, per-context board sections, inbox
  events, limits, traversal rejection, and summary counts now load without the
  temporary Node monitor.
- `tend_board_get` can also load remote devbox state through SSH by running
  the existing `contexts board --json` command on the target and adapting that
  TUI row model into the app board shape. The renderer reads
  `window.ISLANDS_BOARD_TRANSPORT` / `window.ISLANDS_TERMINAL_TRANSPORT` for
  `sshTarget`, `remoteStateDir`, and safe SSH options.
- `src-tauri/src/tend_session.rs` ports `contexts_session_enter` and
  `contexts_session_detach` to native Rust: focusing sessions, demoting prior
  focus by live PID, clearing focus on detach, preserving/merging background
  RPC metadata, and keeping the Pi process running are now native app commands.
- `src-tauri/src/tend_workspace.rs` ports `contexts_working_session_prepare`
  to native Rust: stable manual session keys, shallow-clone workspace paths,
  branch/policy validation, force-new run IDs, and refresh-failure blocking.
- `src-tauri/src/tend_workspace.rs` also adds
  `contexts_working_session_start`: the app delegates manual Working Context
  starts to the installed Pi `contexts enter <context> <branch> --start` runtime,
  locally or through SSH, with safe argument validation and `PI_TEND_HOME`
  propagation for configured local or remote state directories.
- The static renderer now has a compact New Run control for the default
  Working Context. It starts or reuses a manual session, enters it immediately,
  and hides the context grid while focused so the Pi session can keep running in
  the background when the user returns to the board.
- `src-tauri/src/tend_upload.rs` ports `contexts_session_upload_prepare` to
  native Rust: local file/workspace validation, inert upload paths,
  collision-safe filenames, composer references, zellij-drop rejection, and
  symlink guards for workspace roots, sources, parents, and targets.
- `src-tauri/src/tend_upload.rs` also adds
  `contexts_session_upload_transfer` for the local-app/remote-devbox shape:
  Tauri streams a dropped local file over SSH stdin into the focused session
  workspace, writes only to inert workspace-relative `uploads/` paths, refuses
  unsafe SSH options, checks upload directory symlinks before and after
  creation, and refuses to overwrite an existing remote target. The static
  renderer listens to Tauri webview drag/drop events and uploads dropped files
  for the focused session without stopping or replacing the Pi process.
- The focused-session renderer now keeps dropped-file `composerReference`
  records in a per-session upload tray. The user can send the
  workspace-relative uploaded paths into the attached Pi session, so a local
  drag/drop becomes an agent-readable file reference instead of a laptop-only
  path.
- `src-tauri/src/tend_file.rs` adds `tend_session_file_preview`: a bounded
  local or SSH-backed workspace-relative file reader for the focused-session UI.
  It rejects traversal, symlink workspaces, symlink parents, symlink targets,
  unsafe SSH options, and oversized preview requests. The renderer can open
  uploaded files or changed files into a compact File Preview panel without
  shelling into the session.
- `src-tauri/src/tend_file.rs` now also adds `tend_session_files_list`:
  a bounded local or SSH-backed workspace file browser/search command for the
  focused-session UI. It browses one directory when the query is empty, searches
  recursively when a query is present, skips noisy directories such as `.git`,
  `node_modules`, `target`, and build output, rejects traversal and symlinked
  directory targets, and returns compact file/directory rows that open through
  the existing File Preview panel.
- `src-tauri/src/tend_review.rs` ports `contexts_session_review_prepare` to
  native Rust: git diff command planning, safe base-ref validation, diff hashes,
  truncation, file status summaries, totals, and branch-range preview packaging.
- `src-tauri/src/tend_review.rs` also adds
  `contexts_session_review_snapshot`: the app can now read real workspace diffs
  with `git -C <workspace> diff HEAD` locally or `ssh -T <target> 'cd
  <workspace> && git diff ...'` remotely, then render the same hashable preview
  model. The focused-session renderer shows a refreshable Changes panel with
  source totals, file statuses, and diff hashes.
- `src-tauri/src/tend_review.rs` now adds
  `contexts_session_review_decide`: approve/reject commands recompute the
  current preview, require the exact expected diff hash, record a durable
  decision under `.pi/review-decisions/`, reject stale decisions, and make
  reject restore tracked workspace changes to `HEAD` only after the decision is
  written. The renderer chooses the dirty working tree when present, then the
  first non-empty visible source, so the action follows the meaningful diff
  shown on screen.
- `src-tauri/src/tend_browser.rs` ports `contexts_browser_monitor_prepare` to
  native Rust and removes the Tauri fallback to the temporary Node command
  monitor. All declared `contexts_*` Tauri commands now execute natively; unknown
  commands return `UNKNOWN_COMMAND` directly.
- `src-tauri/src/tend_browser.rs` now owns the first app-managed browser
  monitor lifecycle too: `contexts_browser_monitor_start/status/stop` launch the
  local browser CDP command plus foreground SSH tunnel, report the local app URL
  and remote CDP URL, and stop the app-owned tunnel process without using the
  old detached `ssh -fN` shape.
- The focused-session renderer has a Browser Bridge panel for target and port
  inputs, Start/Stop lifecycle controls, status, and the local forwarded app URL.
- `src/tend-command-cli.mjs` remains as a JS parity/development harness for
  the command envelope; the Tauri app no longer shells through it.
- `scripts/setup-machine.sh` is the first branch-local bootstrap for another
  machine: it installs local dependencies, installs packages from
  `package-manifest.json`, applies the `pi-web-access` `typebox` workaround,
  links Pi config into `~/.pi`, and exposes `contexts` plus `tend-app`.
- `scripts/tend-app` runs/checks/tests/builds the local Tauri shell through
  `cargo` directly, so launching the app does not depend on a globally installed
  Tauri CLI.

# 01 — Delete remote daemon homes

Status: resolved

## Charter

Remote daemon homes (the multi-home model: SSH-reached daemons, home
join/skew handling, unreachable stamps, reconnect diffing) are deleted end
to end. Tend after this slice knows exactly one daemon: the local one.

## Scope — find and cut the whole chain

- Shell/renderer: the homes model in `ui/src/tauri-client.ts` (`home`,
  `unreachable`, `attentionBeforeOutage`, `attentionWhileAway`,
  `attentionSessionIds` — the reconnect-diff machinery), homes decode in
  `ui/src/client.ts`, any homes UI in `App.tsx` (unreachable stamp, home
  chrome), fixtures in `visual-fixtures.ts`.
- The away-note chain dies with its data source: `AwayNote` in
  `ui/src/tend-ui.tsx`, its `CONTEXT_VIEW_MODULES` entry in
  `src/context-view-surface.ts`, its render in `DefaultContextView`, its
  tests. (It was added 2026-08-02 in `8c60d1de`; it lived a day — honest
  demolition.)
- Rust shell: any homes probing/config in `src-tauri` (multi-home settings,
  remote socket wiring). The *local* daemon probe + upgrade handshake are
  bedrock — do not touch retirement logic.
- Sidecar/CLI: remote self-provisioning + migrate commands and the SSH relay
  plumbing in the `tend` CLI, daemon-sidecar remote arms.
- Docs that present homes as current (`docs/remote-daemon-briefs.md` etc.):
  move content-worth-keeping nowhere — delete; git keeps it.

## Keep (bedrock — the knife stops here)

Local daemon lifecycle: socket, pid lock, health probe, build-id retirement,
`/v1/*` local routes, canvas stream. Sessions over the local transport,
including SSH-*launched* sessions if they are session-transport features
rather than daemon-home features — read the seam before cutting.

## Gates

`bun test` 0 fail · `bun run check-types` · Rust touched ⇒
`bun run build:sidecar && bun run build` + `cargo test` (from `src-tauri/`).
Tests of deleted machinery leave with it; pins that mention it get updated.

## Answer

Tend knows exactly one daemon. Nothing in the tree can name a second.

### What was cut, chain by chain

**Rust shell.** `homes.rs` (818), `provision.rs` (552) and `ssh.rs` (77)
deleted outright. In `lib.rs`: `resolve_home_socket_path`, `LOCAL_HOME_ID`,
the `homes`/`homes_directory`/`resources_directory` state, `ensure_remote_homes`,
`require_configured_remote_home`, `attachment_host`, the
`native_home_ensure` and `native_home_provision` commands, `run_provision_ssh`
+ `NativeProvisionRunner`, `remoteHomes` on the bootstrap payload, and the
`home`/`host` parameters on every bridge and attachment command. The
canvas-stream cancellation went from a `HashMap<homeId, _>` back to one
`Option`. In `settings.rs`: `remote_homes`, `MAX_REMOTE_HOMES`,
`is_valid_home_host`, `are_valid_remote_homes`, `has_remote_home`. In
`attachment.rs`: the whole remote arm — `REMOTE_ZELLIJ_SOCKET_DIR`, the three
remote scripts, `remote_ssh_arguments`, the three `*_command_for_host`
builders, `remote_zellij_attach_command` — and the `AttachmentKey` collapsed
from `(Option<host>, id)` to `id`.

**Renderer.** `tauri-client.ts` lost the entire second-canvas engine: the
`RemoteHome` record, `localState`/`state` split, `renderMerged`, the
`entityHome` routing map, `attentionSessionIds`, `markRemoteUnreachable`,
`markRemoteBuildSkew`, `scheduleRemoteRecovery`, `startRemoteStream`,
`runPeriodicReensure`, `reensureUnreachableHome`, `setupRemoteHomes`,
`retryRemoteHomes`, `ensureThenStartStream`, `reconcileRemoteHomes`,
`unreachableRemoteError`, `hostForAttachment`, the home issue/skew tables and
every home decoder (864 lines). `client.ts` lost `TendHomeView`,
`TendHomeProvisionStage/Result`, `provisionHome`, `settings.remoteHomes`, and
the three shell-assigned context fields (`home`, `unreachable`,
`attentionWhileAway`). `daemon-rpc.ts` lost its `home` route. `App.tsx` lost
the Remote homes settings section, `RemoteHomeAddField`, the provision
progress state, `homeStatusTone`, `isValidRemoteHost`, `remoteHostFromHomeId`
and the unreachable gating on drops and session actions.
`main-window-visibility.ts` lost `createTauriClientVisibility` — a synchronous
mirror that existed only to pace the re-ensure loop (the async
`MainWindowVisibilityPort` the App's attachment windows use is untouched).

**Away note.** `AwayNote` in `tend-ui.tsx`, its `CONTEXT_VIEW_MODULES` entry
in `context-view-surface.ts`, its placement in `DefaultContextView`, the
`unreachable`/`attentionWhileAway`/`session.actionsDisabled` fields of
`TendViewRuntime`, and its test. It shipped 2026-08-02 in `8c60d1de` and
lived a day.

**The devbox kit.** All ten `scripts/devbox-*` files plus
`scripts/devbox-container/`. Every one of them was a way to reach or provision
a home: the container is "an ssh-reachable Linux host the Settings → Remote
homes → Set up flow provisions", `devbox-provision.sh` is that flow without
the GUI, `devbox-checklist.ts` reads a *provisioned home* over the forwarded
socket, and `devbox-recipe.test.ts` is the ratchet pinning the script to
`homes.rs`/`provision.rs`. With no homes there is nothing to provision.

**Build.** `build-sidecar.ts` no longer cross-compiles the two Linux daemons
(they existed to be pushed to a home over ssh); `--all-targets` and the
`resources/*` bundle entry are gone with them, and `tauri:build` no longer
passes the flag. That is ~205 MB of binaries the bundle stopped carrying.

**Sidecar/CLI.** Nothing to cut: `daemon-sidecar.ts` has no remote arm, and
there is no `tend` CLI in this tree — the self-provisioning the ticket names
had already migrated into `provision.rs`, which is deleted.

**Docs.** `remote-daemon-plan.md`, `remote-daemon-briefs.md`,
`devbox-container.md`, `devbox-test-plan.md`, and `local-test-plan.md`
(titled "daemon homes + boards"; its §5 walks a Remote homes section that no
longer exists and calls deleted scripts).

**CSS.** The `settings-home*` block, `.session-card__state--unreachable`, and
the three `status-dot--positive|neutral|negative` tones the homes list was the
only user of.

### Keep/cut judgment calls

- **SSH as session transport → KEEP.** `execution: { kind: "ssh", host }` on
  a session launch, `interceptSshSessionLaunch`, `zellij.ts`'s ssh arm, and
  `discoverSshHosts`/`ssh-config.ts` are the *local* daemon running a
  session's program on another box. No homes involvement, no forwarded
  socket. Brian's mid-cut ruling in the map says the same. Untouched.
- **The `· <host> over ssh` transport badge → KEEP, and I had to put it
  back.** I cut `runtime.transportHost` with the homes chain; `bun test`
  caught it in one failing test. The badge has two feeds: `context.home`
  (homes, cut) and `context.execution.host` (session transport, keeps). It
  now reads only the second.
- **The remote-host arm of attachments → CUT.** It looks like transport, but
  `lib.rs::attachment_host` validated the host against `has_remote_home`, so
  the only host it could ever reach was a configured home. It is a home
  feature wearing a PTY.
- **`ssh.rs` → CUT.** Its only callers were `provision.rs` and the
  attachment remote arm. Both gone.
- **Local daemon lifecycle → UNTOUCHED.** Socket, pid lock, `probe_tend_health`,
  `daemon_command`, build-id retirement, `ensure_action`, `/v1/*`, the canvas
  stream. `daemon.rs` changed by exactly one line: a `remote_homes: Vec::new()`
  in a settings fixture.
- **The wire's exact-keys pin → KEPT, restated.** Three tests pinned that the
  canvas decoder refuses a context carrying `home`/`unreachable`/
  `attentionWhileAway`. The fields are gone but the contract that made them
  refusable is not, so one survives as "rejects a snapshot context carrying a
  key the wire does not name."
- **The two-column Settings dialog → collapsed.** With the homes list gone
  the right-hand column was empty and the 940px width was justified in a
  comment by "the eight-home maximum". Leaving an empty half-dialog would be
  debris from the cut, so the grid is one column again. No new surface.
- **`local-test-findings-2026-07-25.md`, `HANDOFF.md`, `agent-boards-plan.md`,
  `context-tools-and-companions.md`, the example READMEs → LEFT for 06.**
  Past-tense records whose other half is ticket 03's board work; several now
  contain dangling references to files this slice deleted. Flagged, not swept.

### Shims

None. No `// fresh-canvas shim` was needed anywhere — every seam closed by
removal alone.

### Size delta

`git diff --shortstat ea0b23c7..HEAD` before this Answer is committed
(parent = the map commit): **50 files changed, 237 insertions, 8258
deletions** — a net −8,021 lines, plus ~205 MB of cross-compiled Linux
daemons no longer built or bundled. (That range includes `234ee817`, the
orchestrator's commit made from this same worktree, which swept up my
already-staged deletion of `homes.rs`, `provision.rs` and `ssh.rs`.)

### Gates

- `bun test` — **898 pass, 0 fail**, 73 files (was 941 / 74; the homes
  describe, the devbox recipe ratchet, the away-note test and the settings
  homes tests left with their machinery).
- `bun run check-types` — all three tsc projects clean.
- `bun run build:sidecar && bun run build` — both succeed.
- `cargo test` from `src-tauri/` — **67 pass, 0 fail** (was 110; `homes.rs`
  carried 20 of its own, `provision.rs` 11, `ssh.rs` 2, plus the settings and
  attachment remote tests).

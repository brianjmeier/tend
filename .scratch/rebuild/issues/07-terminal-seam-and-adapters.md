# 07 — The Terminal seam and the two free adapters

Status: ready-for-agent
Blocked by: 03
Plan: §10 (interfaces), §9 (free defaults deal), §12 (private
universes)

The `Terminal` interface — the daemon knowing only it — and the two
shipped adapters in `tend/terminals`.

## What must be true

- `Terminal` exactly as §10: `id`, `spawn(launch)`, `alive(id)`,
  `kill(id)`, `attach(id)` → `AttachCommand`.
- zellij salvaged from the archive: pane addressing, corpse clearing,
  `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`.
- tmux written fresh against the public interface alone:
  `tmux -L tend-<uid>`.
- Both implemented purely against the public interface — no private
  hooks; Tend's own code never names zellij or tmux outside
  `tend/terminals`.
- The daemon polls `alive` on its own tick (seconds, not configurable)
  and reconciles at boot; a death flips the session's `alive` fact.
- `adapter-failing` frame on a failing adapter call.

## Notes

Test the daemon side against a fake Terminal; test the real adapters
with their own integration smoke where a zellij/tmux binary exists.

## Salvage study (archive `da96f33b:tend/src/zellij.ts`, read 2026-08-03)

What the zellij adapter carries over, trimmed to the new law:

- **Environment**: every zellij subprocess runs with
  `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>` — the private universe
  (§12). The adapter owns this; a bare `zellij` in a user shell will
  swear the session doesn't exist, by design.
- **Spawn**: `zellij --layout-string <kdl> attach --create-background
  <name>`. The KDL layout is one borderless pane; env vars ride as
  `/usr/bin/env NAME=value… executable args…` (KDL has no env
  attribute); `show_startup_tips false` + `show_release_notes false`.
  Strings KDL-quoted via JSON.stringify.
- **Version gate**: `--layout-string` needs zellij ≥ **0.44.1**
  (measured boundary, not prose: 0.44.0 rejects, 0.44.1 accepts). On a
  failed create, ask `zellij --version` and name the skew — a version
  problem must not wear the costume of a Tend defect. Failed create
  also kill-sessions its own debris.
- **Corpse clearing**: `kill-session` stops a session but leaves it
  listed as "EXITED - attach to resurrect"; `delete-session` forgets
  it. An attach against a corpse resurrects the serialized layout with
  the program SUSPENDED instead of running the launch. So: revive =
  `delete-session` (clear the corpse) then spawn again; kill (the verb)
  = `kill-session` + `delete-session`.
- **alive/list**: `zellij list-sessions --no-formatting`; skip lines
  containing `(EXITED - attach to resurrect)`; first whitespace token
  is the name.
- **Attach**: argv `zellij attach <name>` with the socket-dir env in
  `AttachCommand.env`.

What does NOT carry over:

- The autossh/two-sessions-one-name ssh dance — obsolete: §10 puts
  terminal verbs inside the machine's own daemon, so the adapter is
  SSH-free by construction.
- `sendInput` + pane addressing (the write-chars gotcha): the new
  Terminal interface has no input method — input reaches a session
  through take-over. If a later ticket needs programmatic input, the
  pane-addressing lesson (lowest `terminal_N` from
  `zellij action list-panes`; unaddressed writes silently drop on
  unwatched sessions, exit 0) lives here for it.
- Effect wrappers; the new adapter is plain async with a
  `CommandRunner`-style seam for tests.

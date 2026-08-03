# 07 — The Terminal seam and the two free adapters

Status: resolved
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

## Answer

Landed as `src/tend/terminals.ts` (both adapters + the `CommandRunner`
seam) with 17 tests plus two context-build tests; `tend/terminals` now
resolves inside context builds through the same globalThis-symbol table
as `tend`, and an unknown `tend/...` submodule falls through to Bun's
own naming failure.

- **zellij** (salvaged, trimmed): KDL layout spawn with the env-wrapper
  convention, `--create-background`, the private
  `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>` universe; `alive` reads the
  listing and a corpse ("EXITED - attach to resurrect") is not alive;
  `kill` = kill-session + delete-session with the listing as arbiter
  (corpse clearing is therefore free at the seam: revive's re-spawn
  never meets a remnant); a failed spawn asks `zellij --version` and
  names an old zellij (< 0.44.1, the measured boundary) as itself.
- **tmux** (fresh, public interface only): private `-L tend-<uid>`
  socket, detached `new-session` with the same env-wrapper, `=`-pinned
  exact-match targets (prefix matching is how a stranger session
  answers for ours), idempotent kill verified by `has-session`.
  Integration smoke runs against the real binary when present
  (spawn → alive → kill on the private socket — green here).
- **Deliberately absent**: any ssh knowledge (§10 puts terminal verbs
  inside the hosting daemon — the archive's autossh dance is obsolete);
  an input method (take-over is how input reaches a session; the
  pane-addressing lesson stays recorded above in the salvage study);
  a real-zellij smoke (the installed 0.1.7's universe is out of bounds
  until cutover — the zellij adapter meets its real binary at 08's
  manual smoke with an overridden runner).
- **Moved to 08**, where sessions exist to poll: the daemon's alive
  tick + boot reconciliation, and the `adapter-failing` frame.

Gates: bun suite green (28 in the touched files), tsc clean.

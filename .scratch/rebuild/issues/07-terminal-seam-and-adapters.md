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

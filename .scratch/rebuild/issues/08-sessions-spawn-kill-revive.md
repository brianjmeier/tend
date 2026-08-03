# 08 — Sessions: spawn, kill, revive

Status: ready-for-agent
Blocked by: 07
Plan: §2 (Session), §5 (verbs, credential), §7 (session facts on the
wire)

Three verbs over the seam; sessions appear as cards.

## What must be true

- `spawn` records the context's machine + terminal on the session for
  life, injects `TEND_SOCKET` + `TEND_SESSION_TOKEN` (minted at spawn,
  stored in the document), records the launch, appends in spawn order.
- `kill` removes from the canvas; a self-died session stays
  `alive: false`, revivable, until killed or revived.
- `revive` clears the terminal's remnant and re-runs the recorded
  launch: same id, same card; re-mints the token; alive → successful
  no-op.
- Session facts on the wire: `{id, displayName, alive, machine,
  terminal, card:{context, agent}}`.
- Cards render from Tend-owned facts (displayName, alive) — the slots
  land in 12.
- Verb promises resolve on accept, not render.

## Inherited from 07

- The daemon polls `alive` on its own tick (seconds, not configurable)
  and reconciles at boot; a death flips the session's `alive` fact.
- `adapter-failing` frame on a failing adapter call.
- Manual smoke includes the real zellij binary via an overridden runner
  (never the installed 0.1.7's socket directory).

## Manual smoke (per adapter, §13)

Spawn (curl against the route), attach later at 11, type, kill.

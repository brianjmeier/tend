# 08 — Sessions: spawn, kill, revive

Status: resolved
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

## Answer

Landed as `src/session-host.ts` (the three verbs + credential + poll,
15 tests), `src/procedures.ts` (the user's rpc arms: sessions.spawn /
kill / revive with strict decode, 2 tests), and the wiring: hosting
registers each activation's declared adapter (remembered by Terminal.id
so sessions outlive their context's code) and hands real verbs into the
tend handle; the sidecar boots with tick → pollOnce (reconciliation),
runs the alive poll on its own 2s tick, and serves the procedures.
A hosting test proves the loop can spawn into itself end to end.

Builder decisions:

- The recorded launch is the author's verbatim; TEND_SOCKET +
  TEND_SESSION_TOKEN are injected at the terminal only, so revive
  re-runs exactly what was asked with a fresh token minted on top.
- Scope is two facades over one implementation: verbsFor(contextId)
  walls a context into its own sessions; userVerbs() reaches all —
  same writer, same rules.
- `adapter-failing` is the session host's condition: any failing
  adapter call lands it on the owning context, any success clears it —
  including from the poll.
- A session whose adapter is gone (user-written + context removed +
  daemon restarted) keeps last-known facts and answers verbs with one
  honest sentence; no builtin fallback, because Tend's code names no
  terminal outside tend/terminals (§10).
- move and card-draw still answer not-built (10 and 12).
- The manual smoke (spawn via curl, attach, type, kill — both real
  adapters) runs at 11's close where attach exists.

Gates: 303 bun / 0 fail · tsc clean · both builds · cargo untouched.

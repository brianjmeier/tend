# UX-12 — The live harness boots from the repo: `live.html` points at the real entry

ID: UX-12
Status: ready-for-agent
Type: bug
Priority: unprioritized (blocks the live-proof criteria of other UX tickets)
Created: 2026-09-23
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: headless run of main 615df5b3, 2026-09-23 (runbook §3 and §8.9)
Difficulty: XS
Model: Fable 5.1
Effort: low

## Problem

The live harness is the only way to run the real `TendApp` in a browser tab
against a real daemon. That is the same shell over `createPageTendClient()`,
with `/v1` sent to the daemon socket, and it is the door most UX tickets' live
proofs name. On main it cannot be started from the repo:

- `packages/renderer/live.html:12` loads `/src/live.tsx`, which does not exist.
  The entry is `packages/renderer/src/shell/live.tsx`.
- No Vite root serves `live.html`. `apps/desktop/vite.config.ts:6` roots at
  `apps/desktop/`, which holds `index.html` and `visual.html` only. Its `/v1`
  proxy comment (`:10-12`) still says "The live harness (live.html)".
- The 2026-09-23 run had to add its own `/live.html` route
  (`live-harness.mjs` in the run kit) on top of the unchanged desktop config.
  The docs still describe `bun run dev` serving `live.html`
  (`docs/chat-surface-plan.md:251`, `:273`, `:336-337`, `:408`).

## Outcome

`bun run dev` (or one named script) serves `/live.html` from the desktop Vite
root, booting `packages/renderer/src/shell/live.tsx`, with `/v1` proxied to
`TEND_LIVE_SOCKET`. The stale `packages/renderer/live.html` is moved or deleted,
and the docs name the one command.

## Acceptance criteria

- [ ] `live.html` lives under the Vite root that serves it and loads the real
  entry. Proof: a test (for example beside the design-system tests) that
  resolves every `<script type="module" src>` of each served HTML entry to an
  existing file, and fails on main today for `live.html`.
- [ ] The documented command starts the harness against a daemon on
  `TEND_LIVE_SOCKET`. Visual proof: a screenshot of the live harness showing the
  board with one Shell attached, taken with that command and no out-of-tree
  harness, under `../evidence/`. It depends on CS-19 for a clean `/v1` proxy,
  or the PR documents the buffering forwarder it keeps.
- [ ] `docs/chat-surface-plan.md`'s and `vite.config.ts`'s references to
  `live.html` match the new location.

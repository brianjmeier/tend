# REL-14 — Archiving a Worker leaves at the press, with its sub-workers

ID: REL-14
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Brian, 2026-10-02, on alpha.62: "when you archive a worker, everything should be an optimistic update. Right now, what I see is that the worker kind of hangs in there, then all the sub-workers get no parent, so they become part of the workers for a second and they show in the sidebar, which is super awkward, and then they start disappearing one by one. All of that should happen in the background."

What happens today:

1. The archived Worker stays on screen until the daemon finishes.
2. Its sub-workers lose their parent first and pop up as top-level Workers, in the Workers page and the sidebar.
3. Then they disappear one at a time as each is archived.

## What

- At the press, the Worker and its whole subtree leave every surface together (Workers page, sidebar, palette, Needs you), with no intermediate state where sub-workers stand alone.
- The daemon's archiving of each child continues in the background.
- A refusal brings the Worker back beside the reason, as the optimistic-by-default rule already says (`docs/design-system.md`, `packages/kit/src/optimistic-by-default.test.ts`, `useIntents`).
- The daemon never shows the subtree as orphaned while it archives it: either the children archive before the parent link goes, or the board withholds them until the parent's archive settles.

## Ref

- #468 (optimistic by default, `useIntents`, Workers Clear/Archive leave at the press for single rows)
- `backlog/optimistic-ui/audit.md`
- Workers archive path: `examples/stations/brian/stations/workers` (archive action, sub-worker roster) and the daemon's `sessions.archive`

## Comments

- 2026-10-02 (agent): Done. Cause: the removal hook settles each sub-Worker's roster entry (archived) before the daemon commits its session off the board, so for that window Workers read it as archived while its session stood — the page drew it as a loose top-level row and the presentation stopped relating it to its parent, until each commit removed it. The daemon itself already archives the subtree deepest-first before the parent (acceptance A12 now reads /v1/board/stream and finds no orphan). Fix at the source: a Worker reads archived only once its session has left the board (lib/worker-projection.ts). Optimistic: the shell holds archived sessions and their whole subtree off every surface from the press (renderer sessions/leaving.ts, SessionAffordances.archiving), letting go when the board drops them and bringing them back on a refusal; the Workers page passes each archived slot's session. Needs a new app build for the cross-surface part; the station fix alone lands with a Workers reload.

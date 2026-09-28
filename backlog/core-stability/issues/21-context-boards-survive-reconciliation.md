# CS-21 — A station's boards survive reconciliation

ID: CS-21
Status: done
Type: bug
Created: 2026-09-23
Spec: [Core stability](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: high

## Problem

A station's own boards (not a session's) vanish 0.7–2 s after any patch.
This happens on main (e35a31b0) and on PR #293 alike. The station
reconciliation in `apps/daemon/src/contexts/context-hosting.ts` rebuilds
each station's record keeping `draw`, `sessions`, `defaults` and
`conditions`, but not `boards`. The state document already accepts station
`boards`, but reconciliation erases them before they can survive a restart.

Fable found this while proving PR #293. The reproduction is in PR #293's
body (open question 6) and in
`backlog/board/evidence/2026-09-23-board-authoring/README.md` on branch
`claude/board-authoring-in-tend`.

## Outcome

A station's boards survive reconciliation, reloads and a daemon restart,
exactly as a session's boards do.

## Acceptance criteria

- [x] A test patches a station board, runs reconciliation, and reads the
  board back unchanged. It fails on main today.
- [x] A test restarts the daemon, restoring the state document, and reads
  the station board back. If the state document needs a new field, it gets
  a versioned migration step per CS-05.
- [x] Visual proof: a video of drawing on a station's board that is still
  there 5 s later and after a reload, before (main) and after.

## Comments

2026-09-24 — The reviewed 5-line reconciliation fix landed through PR #376, a linear replacement
for #315. Both behavior-first cases, 123 adjacent board/state cases, types/dependencies and sidecar
build passed at the exact head. Full context-hosting had five host-load failures; four passed alone,
and the fifth timed out alone on exact unmodified main. The [before/after live proof](../evidence/2026-09-23-cs21/README.md)
shows the station board after 5 s, reload and daemon restart. No schema migration was needed.

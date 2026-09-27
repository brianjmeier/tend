# ST-20 — A shipped station composed in memory, not on disk

ID: ST-20
Status: needs-triage
Type: task
Created: 2026-09-21
Spec: [Stations](../spec.md)
Project: Stations
Was: a follow-up Brian accepted from #270 (S8b)
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

#270 hosts a shipped station from a composed tree the daemon writes to
`<state>/stations/<name>/` — the bundle's `native/<name>/` with the person's overlay
(`<stations directory>/<name>/`, an entry-less folder) laid over it by path, rebuilt
when either side moves. That was the smallest change that left every downstream
mechanism (fingerprint, transfer snapshot, journal, remote sync, inspectSource) unaware
of overlays. The cost is a second copy of the shipped code on disk per native station,
rewritten on every app update and every settings save.

## Outcome

The daemon composes the two roots without a copy: discovery, the fingerprint walk and
the transfer collector take a layered root (an ordered list of directories, later
winning by path) instead of one directory, and the composed tree on disk goes.

## Acceptance criteria

- [ ] `<state>/stations/` is not written; a native's `directory` in discovery is the
  bundle's and its `overlay` the person's; every reader that walked one directory walks
  the layered root.
- [ ] Fingerprints and transfer digests for a native with no overlay are byte-identical
  to today's (the composed tree and the bundle tree are the same files).
- [ ] The hosting tests from #270 (overlay settings, recompose on bundle change,
  customize over an overlay) pass unchanged in what they observe.

## Comments

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **needs-triage**.
Ranked **#95 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Touches discovery, fingerprinting and the transfer/sync path across the daemon with a byte-identical-output requirement — cross-package and failure-prone if done wrong.

Out of date:

- Confirmed current: apps/daemon/src/contexts/context-hosting.ts:2028 still `cp(overlay, composed, {recursive: true, ...})`s a full composed tree per native — the ticket's problem statement is accurate, not stale.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

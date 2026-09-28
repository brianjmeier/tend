# AL-08 — Reconcile the two backlog inventories without losing tickets

ID: AL-08
Status: done
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: none
Spec: [Alpha launch](../spec.md)

## Problem

The backlog planning branch and current main diverged while implementation
continued. Some newly filed issues are absent from main; main added others.
Different issue files also reuse CS-16, HR-03, SDK-04, ST-21 and WC-13–15
for different subjects. An ID-only task list can silently route an agent to
the wrong work. The alpha inventory uses paths to avoid that now.

## Outcome and acceptance

- [x] Integrate every unique issue path from the two source commits named in
  the alpha inventory into one canonical backlog on current main. Preserve
  later comments and evidence when the same ticket changed on both branches;
  do not overwrite a merged completion with an older `ready-for-agent` label.
- [x] Give every distinct subject a unique ID. Update filenames, headers,
  README/spec rows, cross-ticket links and the alpha inventory together.
  Record the old→new mapping, including both CS-16 subjects and WC-13–15.
- [x] Recheck `done`, `built`, `wontfix`, `alpha` and `defer` against current
  code and merged PR evidence. A path marked `closed` solely from metadata
  still needs its existing completion proof; a disputed status remains open.
- [x] Run a mechanical link/ID/index check. Publish the reconciled backlog
  through a reviewed docs-only commit; no product code or installed state changes.

## Comments

2026-09-27 — The isolated [reconciliation receipt](../reconciliation.md)
records 288 canonical issues, unique IDs, complete indexes and local-link
validation. Independent review first rejected stale cross-ID references; the
follow-up fixed them and received a GO. Commits `62dba2abc` and `4eb393bb6`
landed directly on main. PR #395 remains held.

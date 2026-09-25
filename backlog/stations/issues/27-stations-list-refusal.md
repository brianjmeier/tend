# ST-27 — Settings says when the station list cannot be read

ID: ST-27
Status: done
Type: task
Created: 2026-09-25
Blocked by: none
Spec: [Stations](../spec.md)

## Problem

The shipped Workers station declares switch settings. A renderer that does
not decode those fields loses the entire `stations.list` answer. Settings then
shows an empty Shipped section and may call Workers "Yours" because it cannot
classify the snapshot contexts without the station list. A malformed setting
can instead reach the Configure sheet and fail while drawing it.

## Outcome

The renderer decodes the SDK's admitted settings schema, shows the daemon's
list refusal with Retry when the read fails, and claims no Shipped or Yours
classification until a successful read restores the list.

## Acceptance criteria

- [x] The shipped Workers schema with its two switches decodes, and an
  unknown or malformed field refuses before Settings renders it.
- [x] A failed `stations.list` read is visible in Settings › Stations with
  Retry; it does not display "Shipped 0" or classify snapshot contexts as
  "Yours" without station metadata.
- [x] A successful later read clears the refusal and restores the list.
- [x] Focused renderer tests, types, dependency boundaries, and desktop and
  mobile builds pass on the current-main child branch.

## Comments

2026-09-25 — Split from historical provider PR #304 during its current-main
replay. That PR called this renderer bug ST-21, but canonical ST-21 belongs
to ST-16's inference credential and ST-22–26 are reserved on the backlog
branch. Those tickets remain untouched. The
implementation is on the child branch after ST-11/ST-19; the reviewed fix and
its exact-head local checks are complete. Historical visual captures are under
[the station-list evidence](../evidence/2026-09-23-st27-stations-list/README.md).

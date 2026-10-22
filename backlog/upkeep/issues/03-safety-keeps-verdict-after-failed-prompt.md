# UPK-03 — A Safety verdict that arrives after the reviewer prompt failed is kept, not dropped

ID: UPK-03
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

The Safety reviewer answered checks in about 3 s, yet the gated calls were
recorded unavailable and the station logged `No check X is waiting for a
verdict`, stalling delegates, inspects and file writes (R-10, R-11, R-40).
`review()` awaited the reviewer prompt and the answer together; when the
prompt, archive or spawn rejected, it deleted the pending check and rethrew,
so the gate recorded the call unavailable at once. A prompt can fail after the
words reached the reviewer, and its verdict was then refused. `verdict()` also
accepted only the session the reviewer had already recorded, so a freshly
spawned reviewer answering before its spawn returned was refused.

## What

`review()` now resolves on the verdict alone. A failed prompt keeps the pending
check, reports the error through a new `report` seam, and re-arms its timer to
`promptGraceMs` (30 s, through the injected clock), after which the check fails
with `The Safety reviewer could not be asked: <error>`. The check is removed
only when its answer settles. `verdict()` takes a predicate and accepts any
session holding the reviewer ref (the station's `isReviewerSession`).

Tests in `stations/safety/reviewer.test.ts`: a prompt that fails after reaching
the reviewer still takes its verdict; with no verdict the check fails after the
grace on the manual clock; a reviewer answering before its spawn returns is
heard.

## Comments

Fixed by the commit containing this ticket, `fix(safety): keep a verdict that
arrives after the reviewer prompt failed` (station code; reload). Mirrored
under ai-sharing's `brian-setup/tend/contexts/safety/`.

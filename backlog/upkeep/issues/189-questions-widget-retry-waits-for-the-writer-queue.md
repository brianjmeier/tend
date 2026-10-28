# UPK-189 — The questions widget's retry waits for queued board patches before it re-reads

ID: UPK-189
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-297 (report 166). The questions widget failed to draw board b-50db3192… 26 times with "is at revision 107, not expected revision 106". `drawWithin` (`apps/daemon/src/sessions/asks-widget.ts`) retried a revision clash straight away against `writer.current()`, the last saved document. A board patch queued behind the widget's failed patch was not saved yet, so each retry read the same stale revision, queued behind that patch, and clashed again. UPK-110 added the retries, but they could not win while patches were still queued.

## What

- On a revision clash, the widget waits for the writer queue to drain (`writer.writeIfChanged(() => undefined)`) before it re-reads the board and draws again. Computing the ops inside `writer.change` would skip `boards.patch` and its permission checks, so the widget keeps going through `boards.patch`.

Tests: `apps/daemon/src/sessions/asks-widget-board.test.ts`, "a redraw that loses to a patch still queued behind the writer tries again once the queue is saved".

Size: install.

## Comments

- Landed in the commit that adds this ticket.

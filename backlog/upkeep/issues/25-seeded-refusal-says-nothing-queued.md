# UPK-25 — An act refused before the board's first read says it was refused and when to try again

ID: UPK-25
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Report 30 (R-35): after a restart, `actions.prs.to-workers` and every other
gated act answered "This board has not read its source since it started; this
runs after the next read." Nothing was queued and nothing ran later, and the
agent could not clear it: `board.read` is not the station's GitHub read. The
refusal is by design (the board holds only seeded facts until its first read),
but its words promised a later run.

## What

`lib/lanes/store.ts` replaces `SEEDED_WORD` with
`seededRefusal(nextReadAt, now)`: "Refused, nothing was queued: this board has
not read its source since Tend restarted. Its next read is due at HH:MM UTC (in
N min); ask again after it." — "within a minute" when no later read is known.
The lane store gains `nextReadAt()` (the later of GitHub's rest, the budget
reset and the next cadence), used by its own `requireRead` (Backlog too) and by
the PRs station's `afterRead` gate.

Tests: `stations/prs/admission.test.ts` — `fix` and `toWorkers` on a seeded
row say nothing was queued, name the resting time, and never say "this runs
after the next read"; `lib/lanes/store.test.ts` pins both wordings.

## Comments

- Landed in the commit that adds this ticket (`fix(stations): …nothing was queued…`).

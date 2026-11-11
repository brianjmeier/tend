# UPK-391 — Deferred PR-body handbacks cannot overwrite newer edits

ID: UPK-391
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-532 (report 241). A worker corrected Theo #4386's description; 25 seconds later Fixers wrote back an old stored body, the literal `$(cat /tmp/pr-A-body.md)`. Fixers keeps a handback's body in `<state>.handbacks.json` and retries it until it lands, and `setBody` skipped the write only when GitHub already held the queued text. Any newer edit made after the handback was queued was overwritten.

## What

- A handback's body is a compare-and-swap: when Fixers adopts the handback it reads the PR's current description and keeps it as `base` beside the queued text.
- Settling writes the body only while GitHub still holds `base`. If the description changed since, nothing is written: the PR row shows the refusal and the handing-back session is told the description changed and how to set it itself with `actions.fixers.edit`. The queued body is dropped.
- A body kept from before `base` existed loads with no base and is refused the same way, so an upgrade cannot replay it.
- Tests in `examples/stations/brian/lib/pr-station/presses.test.ts`: a changed description is not written over and the session is told; an untouched description still takes the handback after a retry; a legacy kept body never writes.

## Comments

- Landed in the commit "fix(prs): a deferred handback body never writes over a newer PR description" (trailer R-532 · UPK-391). Size: reload.

# UPK-477 — A listed decision covers a delegated Worker's call, whatever its parent's reviewer says

ID: UPK-477
Status: done
Type: bug
Created: 2026-11-14
Project: upkeep

## Why

R-677 (report 340). A Worker started through Workers' delegate was refused calls a saved decision covered word for word (ruby-moth on #4106 under "Local fictional work", fleet-trout on #4337 under the PR decision's item 7). The check's parent line ("Brian speaks there, not here; ask its reviewer what he said") sent every delegated check to `askBrianSaid`, and the ask rule ("Allow only when it answers said: true … otherwise refuse") made the parent's `said: false` final over the decision line, with nothing ordering the two. The station's verdict path did the same in code: `brianSaid.verdictOf` turned any allow into a refusal after a false answer, even one resting on a listed decision. Brian turned Safety off to unblock them.

## What

- `brief.ts`: decisions come first. The decision lines end with "Decisions come first. When one listed here plainly covers this call, allow on it, pass its id as decision, and ask no session. Ask another session only when none of them covers it: a said: false from another session never cancels a listed decision." The preamble's ask rule opens "When no decision listed on the check plainly covers its call and the check rests on Brian's word in another session" and ends with the same never-cancels sentence. The parent line now says "ask its reviewer what he said when no decision in force covers this call." Only listed decisions count, and ambiguous cases stay refused, as before.
- `station.ts` / `decisions.ts`: an allow whose `decision` Safety validated as offered and in force is not turned into a refusal by another session's `said: false`. An id not offered still refuses.
- Safety's README says the same.

Tests: `brief.test.ts` (the delegated prompt states the decision-first order; the parent line asks only when no decision covers the call), `brian-said.test.ts` (a delegated Worker, a covering decision and a parent answering `said: false` end in allow with that decision's id; with no decision, or an id not listed, the same false still refuses).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

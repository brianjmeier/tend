# UPK-43 — An agent that takes over from a spent program is told the limit isn't its own and to carry on now

ID: UPK-43
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-93: after Claude Code's five-hour limit (23:13–23:39 UTC) Tend moved
rustic-mink, windy-puffin and lucky-finch to Pi, but the agents on Pi acted
as if still limited: rustic-mink said "Once the limit resets I'll resume" and
stopped. `compactOnTarget` handed the target the carried conversation, whose
last agent row was the source's "You've hit your session limit", then only
"Acknowledge with one word." and the failed prompt. The return path and the
warning path's `HANDOFF_FROM_SOURCE` said nothing of the limit either, and no
brief said Tend moves sessions on a limit.

## What

- `packages/tend/src/handoff.ts`: `HandoffInput.labels { source, target }`
  (`Claude Code · Opus 5.5`), filled by the daemon's `handOffOnLimit`.
  `takeoverMessageOf` replaces the bare acknowledgement on an exhaustion move:
  who the target is, whom it takes over from, the window, the reset in UTC,
  "That limit is not yours … carry on with the work now", background work
  ended with the old process, and that Tend moves it back at the reset.
  `returnMessageOf` on the way home; `handoffFromSourceOf` prefixes the
  warning path's handoff with the same who/why/until line.
  `HANDOFF_ACKNOWLEDGEMENT` is gone.
- `examples/stations/brian/lib/usage-limit-guidance.ts`: one sentence, in the
  Worker collaboration skill and every lead's skill: Tend moves you on a
  usage limit and back at the reset; never stop to wait.
- R-92's `movedFor` and move note are unchanged.

## Comments

- Landed in the commit "fix(conversations): an agent taking over from a spent
  program is told the limit isn't its own and to carry on now".

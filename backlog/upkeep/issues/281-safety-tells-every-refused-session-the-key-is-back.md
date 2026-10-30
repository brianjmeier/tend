# UPK-281 — When a model key answers again after an outage, everyone it blocked hears once that Safety and the PRs workers are back

ID: UPK-281
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-395 (report 232). The litellm key brian-prs-automation-key ran out of budget from about 21:48Z to 00:00Z. When it came back, only one session heard "Safety is reviewing again": the session whose check happened to succeed first. Brian, the PRs lead and the other refused sessions heard nothing, and agents went on saying they were "blocked only by the safety checker being down" after it recovered.

The cause was in `stations/safety/outage.ts`. `refused()` kept a single `caller` in the route's down state, and `reviewed()` mailed "answers again" only to `caller ?? back.caller`. Sessions turned away with the standing outage line were never recorded.

## What

- `outage.ts` records each session turned away while the route is down: refused by the provider, or by the standing line in `reviewer.ts` at `start` and `review` (`turnedAway`). The record sits with the outage's `since`. Each recorded session is mailed the down alert once per outage.
- The first successful review after the down mark mails each recorded session once: "Model key <alias> answers again (down <since>–<now>, <N> min). Safety is reviewing again; PRs reviewers and fixers are resuming." It also journals that line once, where the down alert goes. Request ids are keyed by the outage start and the session.
- A refusal within one probe interval of the key answering again reopens the same outage. Down and back stay one pair per session.
- Safety's page shows the back line for an hour after the key answers again (`SafetyDraw.back`). The down banner is unchanged, and Safety files nothing new.

Tests: `outage.test.ts` (three sessions each hear down and back once with the window and minutes; a second review sends nothing; two outages send two pairs with distinct request ids; a flap within a probe interval sends one pair; the back line shows for an hour), `reviewer.test.ts` (each refused caller is told down once and back once through the reviewer), `tend.view.test.tsx` (down line while down, back line after).

## Comments

- Landed in the commit that carries `R-395 · UPK-281`.
- The PRs side is unchanged. R-393 wakes held PRs workers, and this broadcast only tells sessions.

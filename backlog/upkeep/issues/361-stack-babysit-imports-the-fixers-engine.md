# UPK-361 — stack-babysit imports the PR engine from Fixers after the Fixers/Reviewers split removed the PRs station

ID: UPK-361
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-490 (report 278). ai-sharing's `brian-setup/stack-babysit/babysit.ts` imported briefs, facts, lanes, memory, rules and the lanes/rules-engine libs from `../tend/contexts/prs/`, which ai-sharing 71a947532a removed after the split. The terminal stack babysitter failed on import. It also lifted its node selection out of `PULLS_QUERY`, which is gone: `facts.ts` now builds `pullsQueryOf(numbers)` from a private `PULL_FIELDS`. The rolling-slices skill still sent the finished draft PR to "the PRs station".

## What

- `examples/stations/brian/lib/pr-station/facts.ts` exports `PULL_FIELDS`; a test pins that each pull in `pullsQueryOf` asks exactly those fields, so a stack read asks what Tend asks.
- ai-sharing: babysit.ts imports from `../tend/contexts/fixers/lib/{pr-station,lanes,rules-engine}` and uses `PULL_FIELDS` directly in place of the `selectionOf(PULLS_QUERY)` lift; the header says it imports tend/contexts/fixers. rolling-slices §3 and its description name the Fixers station. tend-replacement-review's example path is `contexts/fixers`.

## Comments

- Landed with the commit that adds this ticket.

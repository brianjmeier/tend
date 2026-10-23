ID: TP-03
Status: needs-triage
Type: task
Created: 2026-10-23
Spec: [Tendy wears scarves, evidence of 2026-10-22](https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc)

# Starting a session takes its kit folder and who it answers to as fields the station enforces

**Why**: sandy-bear wrote the same two sentences into every goal: "Answer to Brian only, no coordinator" and "once a PR is out of draft the PR station's fixers own it; stop touching it", and its WORKFLOW.md admits "Tend doesn't enforce this yet; you must". The handoff folder (WORKFLOW.md plus one brief per lane) was the real hand-off, but it travelled as a path inside goal prose.

**What**: `delegate` takes `kit` (a folder the session reads first: workflow, its brief, notes) and `reportsTo` (`user` or a session). The station refuses mail from a session to anything but its `reportsTo` target and its own children, and records `reportsTo` on the roster. The goal text no longer needs to say either.

**How**: Extend the delegate request in the Workers station; the reach check belongs where SPEND-03 and MR-01 put mail reach, keyed on the recorded relation (SPEND-09). The kit is read by the session's own program at start (one line in the arrival guidance pointing at the folder), nothing is injected into prompts.

**Ref**: `examples/stations/brian/stations/workers/lib/delegate-requests.ts`; dev-brian `~/.local/state/tend/workers/handoffs/document-identity/WORKFLOW.md` ("Who you answer to"); SPEND-03, SPEND-09, MR-01

**Now**: A field on delegate and a reach check on mail.

**Toward Tendy**: A scarf is a kit folder with a `status.tsx` beside it; a sprout always reports to Tendy's queue, so `reportsTo` has one value and disappears.

## Comments

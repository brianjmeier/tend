# DAY-04 — After any meeting, turn its Fireflies transcript into action points

ID: DAY-04
Status: later
Type: feature
Priority: alpha
Created: 2026-10-01
Blocked by: tend#449 (Day assistant and proposals); DAY-03 builds the first case (Sprint Grooming)
Spec: [Day station plan](../plan.md)

## Problem

Brian: "there are always useful action points on those transcripts." Meetings
are recorded in Fireflies, and their action points are lost unless someone
copies them out. DAY-03 covers the Sprint Grooming meeting; every other meeting
on Day's calendar has the same need.

## Outcome and acceptance

- When a meeting on Day's calendar ends and its Fireflies transcript is
  available, Day's assistant reads it (Fireflies MCP, already set up in Brian's
  program config) and proposes what to do with each action point: a Later row,
  a Day block, a ticket filed through Backlog, or a message to a worker. Brian
  takes each proposal, and nothing outward happens without his press.
- The proposals appear in Needs you under Day's group, one row per meeting,
  hopping to the assistant with the meeting quoted.
- Which meetings this runs for is a Day setting (all meetings, or a list of
  title patterns). DAY-03's Sprint Grooming uses the same seam with its own
  planning-specific handling.

## Open questions for Brian

1. All meetings by default, or only the ones he lists?
2. Should action points assigned to other people be shown at all (e.g. as
   "to know"), or only his own?
3. How soon after the meeting: as soon as the transcript lands, or at the next
   Wrap up / morning plan?

## Comments

2026-10-01 — Filed from Brian's note while specifying DAY-03.

2026-10-01 — Brian: good idea, but not now. Only Sprint Grooming (DAY-03) reads
its transcript for now; generalise after that works.

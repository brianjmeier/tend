# DAY-04 — After any meeting, turn its Fireflies transcript into action points

ID: DAY-04
Status: ready-for-agent
Type: feature
Priority: alpha
Created: 2026-10-01
Blocked by: DAY-05 (its own PR, stacked after DAY-05); DAY-03 (tend#454) builds the first case (Sprint Grooming)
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

2026-10-01 — Brian: next PR after DAY-05. Reuse DAY-03's transcript reading for Sprint Grooming; the three open questions above are built with their leans unless answered: all meetings except a skip list in Day settings; others' action points as ticket comments when they map to a ticket (same as DAY-03), otherwise not shown; runs when the transcript lands.

2026-10-01 — Brian's flow (replaces the defaults above):
1. **Suggest first, never automatic by default.** When Brian is back from a
   meeting (the meeting ended / AFK Back after a meeting), Day raises a
   suggestion: "Check the transcript of <meeting>?" (a Needs you row + card).
2. **On yes,** the assistant runs the flow through a **sub-worker** of its own:
   it reads the meeting's Fireflies transcript and proposes what to do with each
   action point (Later row, Day block, ticket through Backlog, message to a
   worker) — proposals Brian takes, as in DAY-03.
3. **Fireflies is slow to save a transcript:** the sub-worker sets a **monitor**
   (the existing monitor mechanism) that waits for the transcript to appear,
   instead of failing or polling in its turn.
4. **Recurring meetings:** the sub-worker checks whether the meeting recurs
   (calendar recurrence). If it does, it asks: "Do you want me to do this
   automatically for all <meeting>?" Brian chooses each time it's offered;
   a yes is a per-meeting setting in Day (automatic from then on, revocable),
   a no keeps suggesting.
5. Sprint Grooming keeps its own DAY-03 flow, but the two share everything they
   can: one transcript-reading piece (find the meeting's Fireflies transcript,
   wait for it with a monitor, extract decisions and action points), one way to
   turn action points into proposals (Later rows, Day blocks, Backlog tickets,
   ticket comments, reassignments), and one recurring-meeting check. DAY-04
   extracts these from DAY-03's code rather than writing a second copy;
   grooming only adds its planning-specific steps on top.

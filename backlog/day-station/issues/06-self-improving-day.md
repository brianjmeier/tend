# DAY-06 — Day and its flows improve themselves, with the Retrospective

ID: DAY-06
Status: needs-triage
Type: feature
Priority: alpha
Created: 2026-10-01
Blocked by: DAY-05 (context-replacement tool for the assistant, one action seam)
Spec: [Day station plan](../plan.md)

## Problem

Brian (2026-10-01): "all of these flows and Day in general should be self
improving. It should be aware that something was awkward or went wrong and
suggest an improvement to the context it can do in place. Collaboration with
the retrospective context."

Day and its flows (doubles, Night, grooming prep, meeting transcripts, tidy,
Land) already leave traces when something goes wrong — a refusal, an undo, a
dropped proposal — but nothing reads them as a signal to change the station
itself. The Retrospective station already runs a weekly review of the landing
ledgers and proposes edits to the landing criteria, by hand.

## Outcome and acceptance

1. **Friction is recorded, deterministically.** Each station writes a friction
   record when something went awkwardly or wrong, from facts it already has:
   a checker refusal, a nudge or a silent double, an undone Take or a Change in
   Catch up, a dropped or stale proposal, a refused request between stations,
   a failed start, a Night item held, a reminder ignored, an error or timeout.
   The record names the flow, the step and the evidence; no model decides
   whether something was friction (determinism ruling).
2. **In the moment.** When the assistant (or a flow's agent) meets friction it
   can explain, it proposes an improvement to the station's own code through
   the context-replacement tool (DAY-05) — a proposal Brian reviews, landing
   only behind his press (Allow replace). It says what went wrong, the change,
   and how it was tested.
3. **Over time, with the Retrospective.** Retrospective reads the friction
   records as a third ledger beside the landing ledgers, groups repeated
   friction into findings, and proposes improvements to the station code (not
   only to the landing criteria). Each improvement is discussable in a session
   of its own and lands the same way, behind Brian's press.
4. **Visible.** Proposed improvements appear in Needs you under the owning
   station's group; Log keeps what changed and why.

House rules: collaboration (stations publish their friction; Retrospective
reads it; no station edits another's code — a replacement is proposed to and
reviewed by Brian); core learns nothing about friction; tests first.

## Open questions for Brian

1. Should the Retrospective run on its own (e.g. at Wrap up weekly) once it
   reads friction, or stay "run by hand" as today?
2. In-the-moment improvements: only the assistant proposes them, or any agent
   in a flow (a double, a grooming agent) may?
3. Which friction signals matter most to start with?

## Comments

2026-10-01 — Filed from Brian's note while specifying DAY-04.

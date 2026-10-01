# DAY-06 — Day and its flows improve themselves, with the Retrospective

ID: DAY-06
Status: ready-for-agent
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

1. **Friction is noticed by judgment, not only by rules.** Agents in Day's
   flows (the assistant, doubles, grooming and transcript agents, checkers)
   notice for themselves when something was awkward or went wrong — a step
   that took several tries, a confusing tool result, a flow that didn't fit
   what Brian wanted, a workaround it had to invent — and record it with their
   reasoning. Facts stations already have (a checker refusal, a nudge, an
   undone Take or a Change, a dropped proposal, a refused request, a failed
   start, a Held Night item, an error) are attached as evidence and can prompt
   that judgment, but they don't decide on their own what counts as friction.
   A record names the flow, the step, what felt wrong and why, and the
   evidence.
2. **In the moment.** When the assistant (or a flow's agent) meets friction it
   can explain, it proposes an improvement to the station's own code through
   the context-replacement tool (DAY-05) — a proposal Brian reviews, landing
   only behind his press (Allow replace). It says what went wrong, the change,
   and how it was tested.
3. **Day triggers a retrospective on itself.** Day doesn't wait for a
   Retrospective run: when its friction warrants it (the assistant's judgment —
   e.g. a notable failure, or a day with friction at Wrap up), Day PROPOSES a
   retrospective — a Needs you row Brian takes, never automatic — and on his
   Take asks the Retrospective station to run on Day's friction records through a request
   (collaboration: Retrospective accepts a `retrospect {station, records, why}`
   request and runs its worker on that scope, beside its own landing-ledger
   runs). Retrospective groups the friction into findings and proposes
   improvements to the station's code (not only to the landing criteria); each
   is discussable in a session of its own and lands the same way, behind
   Brian's press.
4. **Not only Day.** Day sees across stations (Workers, PRs, Backlog, the
   doubles' work, grooming), so it may notice friction in any station's flow
   and propose a retrospective on that station too; the Retrospective runs on
   that station's records (the `station` field of the request), and fixes to
   that station's code land the same way, behind Brian's press.
5. **Visible.** Proposed improvements appear in Needs you under the owning
   station's group; Log keeps what changed and why.

House rules: collaboration (stations publish their friction; Retrospective
reads it; no station edits another's code — a replacement is proposed to and
reviewed by Brian); core learns nothing about friction; tests first.

## Open questions for Brian

1. ~~In-the-moment improvements: only the assistant, or any agent?~~ Any agent
   in a flow may propose one (Brian, 2026-10-01).
2. ~~Which friction signals first?~~ Settled: the agents' judgment is the
   signal; facts are evidence.

## Comments

2026-10-01 — Filed from Brian's note while specifying DAY-04.

2026-10-01 — Brian: noticing friction is model judgment, not hardcoded rules (point 1 rewritten).
2026-10-01 — Brian: Day triggers a retrospective on itself; it doesn't wait for one to run (point 3 rewritten).
2026-10-01 — Brian: leans accepted (any agent may propose a fix); running the retrospective is itself a proposal he takes, never automatic.
2026-10-01 — Brian: Day may notice friction on other stations too and propose retrospectives on them; welcome.
2026-10-01 — Brian: undoing a retrospective run withdraws the changes it staged but never discards the issues — its friction returns to Needs you for later; changes already allowed stay (built on tend#457, f14a4f666).

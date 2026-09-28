# ST-01 — The pitch sentence and the five-minute demo

ID: ST-01
Status: ready-for-human
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: PO-01
Difficulty: S
Model: Brian (human)
Effort: medium

## Problem

The Tiago call started three times: the SDK (12:16), the code (13:21, search
could not find `defineContext`), then the examples. The value landed at 33:18,
when Brian said agents communicate with you in more ways than a chat interface.
Tiago's question stood the whole call: which part cannot be done on pi and its
extensions alone (25:17). The demo ran on the dev tree mid-rebuild, so every
context read outdated, then reconnecting (09:19, 10:01).

Nakul's call added two moments Tiago never saw: the Backlog agent that specs a
ticket by asking only questions and hands off, and the Retrospective that reads
what the automation did and proposes changes. Brian's framing there is the
best row of the pitch table: a constrained ask beats a raw Slack MCP, because
the harness decides when asking is allowed.

## Outcome

One sentence Tend is pitched with, one table that answers "what pi alone
cannot do", and a five-minute demo whose order puts the beyond-chat moments
first and the code last.

## Acceptance criteria

- [ ] `docs/pitch.md` leads with the sentence ("agents reach you in more ways
  than chat", or Brian's own wording) and carries a table: each row a thing
  Tend does, the pi-alone answer beside it (the board, the file pointer, the
  sign-in ask at 43:47, rows that are not sessions, the constrained ask).
- [ ] The demo order is written down, per the Demo storyboard artboard: 0:00 a
  worker needs you (the quick reply, ST-04, or the red mark until then); 1:00
  the board drawn by the agent (the RLS registry, 26:58); 2:00 the sign-in ask;
  3:00 PRs and Backlog rows; 4:00 the code, one screen (ST-11).
- [ ] The demo runs on the installed alpha, never the dev tree.
- [ ] Brian writes the sentence; an agent may draft the table.

## Comments

2026-09-18 — Filed from the canvas (PO-01) into the Stations project. Not
tickets but for Brian, from the same call: add Tiago to the repo with read
access, "not for work" said aloud (45:57).

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-human**.
Ranked **#31 (P1)** in the 2026-09-22 prioritization.
Assignment: S · Brian (human) · medium effort — Only Brian can write the sentence and run/validate the live demo; an agent can draft the comparison table and the written demo order.

Out of date:

- References `defineContext` for frame 4:00's screenshot; the shipped primary export is now `defineStation` (packages/tend/src/context-config.ts:316), with `defineContext` only a deprecated alias.

Definition gaps:

- Frame 0:00 of the demo depends on ST-04 (quick reply), which is unbuilt and itself blocked by HR-01 (also unbuilt) — the ticket doesn't say what the demo does if ST-04 isn't ready.
- Frame 4:00 depends on ST-11's one-screen file; ST-11 is now essentially done (packages/tend/src/context-config.ts), which the ticket doesn't reflect.

Needs Brian:

- Brian writes the pitch sentence himself.
- Brian runs the live demo on the installed alpha.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

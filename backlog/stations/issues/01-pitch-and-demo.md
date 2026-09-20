# ST-01 — The pitch sentence and the five-minute demo

ID: ST-01
Status: ready-for-human
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: PO-01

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

# DAY-08 — "What the assistant may do" reads as a decision, not a dump of every action

ID: DAY-08
Status: needs-triage
Type: task
Priority: soon
Created: 2026-10-02
Spec: [Day station plan](../plan.md)

## Problem

Brian, 2026-10-02, on alpha.64's Day screen listing what Day's assistant may call: "this screen is shit."

What the screen is today (`examples/stations/brian/stations/day/assistant-reach.ts`, from DAY-05 / #455):

- One flat column of every station action Tend knows (Backlog, Day, …), about sixty rows, each with an off toggle. Nothing says what turning one on does, which ones matter, or what the assistant can already do.
- Rows that can't be toggled show a repeated grey sentence instead of a switch: "Granted per sessionId, to nobody yet: each station decides later which of these it offers its agents." It shows internal key names (`sessionId`, `workerId`, `id`), explains an implementation detail, and repeats a dozen times. This is the explanation-instead-of-design smell.
- The labels are action names, not things a person decides about: "Not now", "Stand double answers", "Apply report", "Cut a block".
- The layout: a narrow middle column with a wide empty left gutter, switches pushed to the far right, and captions and switches mixed in the same column.
- There is no summary at the top: what the assistant can do now, what it can't, and the one or two things worth turning on.

## Outcome

- The screen opens with what the assistant can do today, in plain words, in a few groups that mean something to Brian (for example: read my day, change my day, act in other stations, talk to workers).
- Choices are made per group, with the individual actions behind a disclosure for the rare case.
- Actions that are granted per object rather than switched on here don't appear as rows with a footnote. Either they leave the list, or they say in one short label who grants them.
- No internal key names, no repeated sentences, and no row without a meaningful state.
- The page uses the station view grid and voices from `docs/design-system.md`. Every control is a real control (no text-only buttons), and it works on the phone.

## Ref

- `examples/stations/brian/stations/day/assistant-reach.ts` and its station test, `tend.view.test.tsx`
- DAY-05 (one action seam): `backlog/day-station/issues/05-one-action-seam.md`; the evidence screenshots under `backlog/day-station/evidence/day-05/assistant-reach-*.png`
- [Everything the UI can do, agents can do]: Brian picks per agent from the full list, so the full list must still be reachable

## Comments

# DAY-08 — "What the assistant may do" reads as a decision, not a dump of every action

ID: DAY-08
Status: done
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

- 2026-10-02 — done in 2cfc44640 (fix(day): one calm plan of the day, a reach screen that decides, calendars in settings) on main.
  - The screen opens with what the assistant does today, five plain lines (read the day and every worker, message a worker checked first, propose changes for your Take, stage a station change behind your Allow, propose or call the rest).
  - Four groups, each with one switch over its switchable actions: Change your day (Day's own actions), Act in other stations (inside Tend, no effect declared), Reach outside Tend or delete (any action declaring `effect`; still judged by the checker, DAY-05 answer 3), Change a station's code (Workers' replacement verbs: "Always"). A group that is partly on says "N of M on". The groups are an `if` on the listing's facts, not a hand-kept list.
  - The full list stays reachable: each group's "N actions" fold lists every action with its own switch (Brian picks per agent from a full list). An action granted per item says "Granted by <station>" in the switch's place; no key names, no repeated sentence. Switches show the asked state at once and roll back with the reason on a refusal (optimistic by default).
  - `allowAssistant` now takes `operations: string[]` so a group flips in one call; its refusal for a per-item action reads "<title>: granted by <station>, not here."
  - Evidence: ../evidence/2026-10-02-day-cleanup/before-day-reach-1440.png, after-reach-1440.png, after-reach-open-1440.png, after-reach-phone.png, after-reach-phone-2.png.


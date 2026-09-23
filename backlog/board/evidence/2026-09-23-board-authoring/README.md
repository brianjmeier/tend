# Board authoring in tend/kit: before and after, 2026-09-23

Branch `claude/board-authoring-in-tend` (at `9e9a97bc` for these runs) against
`origin/main` (`e35a31b0`). ST-08, SDK-09, WB-07, WB-10, WB-11. The full
criterion-by-criterion evidence and the live run with a real agent are in
[`backlog/whiteboard/evidence/2026-09-23-board-authoring/`](../../../whiteboard/evidence/2026-09-23-board-authoring/README.md).
This folder shows the same scripted agent turn before and after.

## How it was run

Two isolated worlds (own `HOME`, XDG and state under the session scratchpad,
per the headless runbook; `~/.config/tend` untouched): one daemon and
desktop renderer from a fresh `origin/main` worktree, one from this branch.
Both hold the same station, `board-live`: `local({terminal: zellij(), agent:
pi()})`, spreading `boardActions`, with no board guidance of its own.

- **After**, the station imports `boardActions` from `tend/kit`.
- **Before**, main has no `tend/kit` board authoring, so the station carries
  its own copy of `examples/contexts/brian/lib/board-actions.ts` and
  `lib/board-authoring/*` (what every station had to do).

On each daemon's `PATH`, `pi` is the acceptance suite's fake pi with a
scripted turn and no model ([`scripted-agent-turn.ts.txt`](scripted-agent-turn.ts.txt)).
The plan is identical in both worlds:

1. take the board and the anchor from the delta Tend appends to the message
   (the board is what the delta prints before the name and revision);
2. `tend tools`, find the station's `boardPlace` and `boardFlowchart`;
3. `boardPlace` a "Next" box right of the person's box; if refused, fall back
   to a raw `board.patch` with computed x/y (what the WB-02 agent did);
4. `boardFlowchart` a review loop below the person's box; if refused, fall
   back to an absolute origin.

Playwright ([`drive-steps.mjs.txt`](drive-steps.mjs.txt)) starts a
conversation, opens its board, draws one box as the person, and sends
"add a box labelled Next to the right of the existing box, then draw the
review flow below it" through the composer. Every command the agent ran,
with its output, is in [`scripted-agent-commands.txt`](scripted-agent-commands.txt).

## Before: origin/main

The delta said `board Board 1 @3`, so the agent passed `"Board 1"`.
`boardPlace` refused (`holds no board "Board 1"`). The fallback `board.patch`
**created a second board** whose id is "Board 1" and drew "Next" there. The
flowchart then found that accidental board, refused the person's box as an
anchor (it is not on that board), and drew at an absolute origin on it.

| | |
|---|---|
| ![the person's box](before-01-person-box.png) | ![the person's board: still only its box](before-02-person-board-untouched.png) |
| The person's box on "Board 1" | After the turn: the person's board holds only its box, and there are two "Board 1" tabs |

![the accidental second "Board 1" with Next and the flowchart](before-03-second-board-1.png)

The second "Board 1": "Next" and the flowchart landed here, away from the
person's box. Video: [`before-turn.webm`](before-turn.webm).

## After: this branch

The delta said `board b-zid8ws "Board 1" @3`, so the agent passed the id.
`actions.board-live.boardPlace` put "Next" 40px right of the person's box,
and `actions.board-live.boardFlowchart` drew the review loop 60px below it,
both on the person's board. There is one board.

![Next beside the person's box, the flowchart below it, one board](after-02-placed-and-flowchart.png)

Video: [`after-turn.webm`](after-turn.webm).

The "yes" label that sits under Publish with a leader through it, in both
runs, is the pre-existing edge-label defect BD-27; this branch moves the
helper and does not change what it draws.

## An unknown board id refuses (WB-10)

Against the two daemons after the turn:
[`unknown-board-refuses.txt`](unknown-board-refuses.txt).

![terminal capture](unknown-board-refuses.png)

- The WB-02 command (`"board": "Board 1"`, the name) refuses, draws nothing,
  and lists the boards as `b-zid8ws ("Board 1")`.
- `boardPlace` given the name refuses the same way.
- A `create` naming a board that exists refuses.
- The board is unchanged afterwards (one board, same revision).
- On main, the same turn left two boards: the person's `b-9gf0vw` with its
  one box, and the accidental `Board 1` with everything the agent drew.

## Local CI at `9e9a97bc` (bun 1.4.2, one job at a time, shared machine)

| Job | Pass | Fail | Skip | Failures |
|---|---|---|---|---|
| core | 2039 | 3 | 25 | 2 root-ignores-chmod (`conversation-host` kill cleanup, lifecycle `fixture` refused cleanup): same on a fresh `origin/main` worktree. `remote-source-publication` "custody is busy" under load: fails on main in the same run of those three files ("authority is busy"), passes on the branch alone. |
| contexts | 636 | 2 | 0 | Both root-ignores-chmod (`context-discovery` unreadable root, `context-hosting` unreadable source): same two on main. |
| machines | 802 | 3 | 0 | ssh/systemd login quirks (`remote-user-service`, `machine-ssh`, `machine-provisioner`): same three on main. |
| ui | 1924 | 2 | 0 | `tend-view-runtime` hit its 5 s timeout at load average ~11 on 4 cores; main timed out on one of the two at the same time. Both files pass 13/13 alone, on main and on the branch. |
| examples | 1354 | 1 | 12 | git 2.43 grep order (`desk-backend`): same on main (twice). Two earlier runs each had one different `worker-desk` timing failure (LSP completion, file-tree filter) besides it; neither recurred, and neither is in code this branch changes. |
| gate | 26 | 15 | 2 | macOS `/private/tmp` cases: the failing set is identical on main. |
| fault harness | 28 | 0 | 2 | |
| streaming performance | 8 | 0 | 0 | |
| check-types, check-deps | pass | | | |

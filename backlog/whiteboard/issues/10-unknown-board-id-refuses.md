# WB-10 — `board.patch` to an unknown board id creates a board silently

ID: WB-10
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Whiteboard follow-ups](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: live check with a real Claude Code agent, origin/codex/provider-feature f7a51d03, 2026-09-23 (WB-02 try-it)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Brian asked a real Claude Code agent to "add a box labelled Next to the right of the existing box".
The agent's only command was:

    tend call board.patch --input '{"board":"Board 1","ops":[{"op":"add","shape":{"id":"s-next","kind":"rect","x":432,"y":170,"w":180,"h":70,"text":"Next"}}]}'

The person's board has the id `b-pgx7v8`. Its *name* is "Board 1". The patch did not refuse.
It created a second board whose id is "Board 1" and drew there. The agent reported success.
The board strip then showed two tabs, both called "Board 1". The person's board still held only
its original box. The agent's next two turns (a flowchart, then a text shape) went to the same
accidental board, because the agent reused the name. Its `board.read` of "Board 1" also did not
show the person's box `s-569vm8`, and the agent noticed that itself.

Three facts compound here, and each one is Tend's:

- **The agent is shown names, not ids.** The delta Tend appends to a message prints
  `board <name> @<revision>` (`packages/renderer/src/boards/board-delta.ts:94,109`: the label is
  the name when there is one). The agent saw `board Board 1 @3` and nothing else to address the
  board by.
- **An unknown id creates a board.** `applyBoardPatch` starts from
  `existing ?? { revision: 0, shapes: [] }` (`apps/daemon/src/sessions/session-boards.ts:484` on
  main, `:483` on f7a51d03). The only check is the per-holder board limit.
- **The guidance says so.** "An unknown board id creates the board." (`packages/tend/src/agent-guidance.ts:135`).

The person's own "new board" also creates through a patch. It mints `b-xxxxxx` and sends
`clear` + `rename` (`packages/renderer/src/boards/board-commands.ts:5-6,19-30`). So creation must
stay possible. It needs to become deliberate.

Evidence (whiteboard):
[wb-02-patch-by-board-name.png](../evidence/2026-09-23-live/wb-02-patch-by-board-name.png) (the
reviewed command),
[wb-02-wb-03-accidental-board.png](../evidence/2026-09-23-live/wb-02-wb-03-accidental-board.png)
(the agent's board: two "Board 1" tabs),
[wb-02-person-board-untouched.png](../evidence/2026-09-23-live/wb-02-person-board-untouched.png),
[wb-02-approve-patch.webm](../evidence/2026-09-23-live/wb-02-approve-patch.webm).

## Outcome

A patch that names a board the holder does not have refuses before any op is applied. The refusal
names the live boards as `id ("name")`, so an agent that passed a name can correct itself in one
step. Creating a board is an explicit act, taken by the person's "new board" and by an agent that
means it (for example a `create` flag or a leading create op; the builder chooses and says why).
Anything an agent is shown about a board carries the id it must pass back.

## Acceptance criteria

- [ ] `board.patch` with an unknown board id and no explicit create refuses, and the board document
  is unchanged. The sentence lists the holder's live boards by id and name. Proof: a case in
  `apps/daemon/src/sessions/session-boards.test.ts`. It fails on main today.
- [ ] An explicit create still makes a new board, and a create for an id that already exists
  refuses. The renderer's `startBoard` uses the explicit form. Proof: session-boards tests plus the
  existing `BoardCanvas` "new board" tests stay green.
- [ ] Restore of an archived board keeps working: `restore` names a known archived id. Proof: the
  existing restore tests.
- [ ] The board delta names each board by its id as well as its name (for example
  `board b-pgx7v8 "Board 1" @3`). Proof: `packages/renderer/src/boards/board-delta.test.ts`.
- [ ] `agent-guidance.ts` no longer says an unknown id creates the board, and says how to create one.
  Proof: an assertion on `TEND_BOARD_SKILL`, beside the one in
  `examples/contexts/brian/contexts/workers/board-guidance.test.ts` or in a new
  `packages/tend/src/agent-guidance.test.ts`.
- [ ] Live proof: the WB-02 try-it prompt, asked of a real agent on a board named "Board 1", lands
  on the person's board with no second board created. A screenshot goes under `../evidence/`.

## Comments

2026-09-23 — Filed from the WB-02 live try-it. Launch-relevant: an agent's first drawing can
silently land somewhere the person cannot see it. See also [WB-11](11-agents-find-board-placement.md),
which covers why the agent reached for raw coordinates at all.

2026-09-24 — The reviewed explicit-create and speakable unknown-board code
landed through PR #377, including own-property handling for inherited names
(`__proto__`, `constructor`) and a delayed-publication/coalesced-drop retry
repair. Focused and real-daemon board-authoring tests pass. This ticket stays
open for its specified live real-agent "Board 1" try-it; the old bridge capture
does not prove the current Tend non-pi adapter path.

# WB-11 — An agent asked to place a shape beside another does not find `boardPlace`

ID: WB-11
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none. [ST-08](../../stations/issues/08-board-authoring-is-tends.md) changes where the fix lands; see Open questions.
Spec: [Whiteboard follow-ups](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: live check with a real Claude Code agent, origin/codex/provider-feature f7a51d03, 2026-09-23 (WB-02 try-it)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

WB-02's completion evidence is a try-it step: a new conversation, asked to add a box beside an
existing one, uses the placement helper. On 2026-09-23 a real Claude Code agent (sonnet, low
effort) was asked in a context that mounts `boardActions` to "add a box labelled Next to the right
of the existing box". It never looked for `boardPlace`. Its first and only command was a raw
`board.patch` with coordinates it computed itself (`x: 432, y: 170`). In the same conversation,
asked for a flowchart, it ran `tend tools | grep -i flowchart` and found
`actions.claude-board.boardFlowchart` at once (WB-03 passed). So the catalogue works. Placement is
the case where the agent had no reason to look.

Why it did not look, from what the agent was handed:

- **The guidance makes the helper optional and does not name the call.** `TEND_BOARD_SKILL`
  (`packages/tend/src/agent-guidance.ts:97-102` on f7a51d03) says "`boardPlace`, where a context
  publishes it" and "Read your tool catalogue and pick what suits the drawing". The operation is
  really called `actions.<context>.boardPlace`, and nothing tells the agent that prefix.
- **The raw patch looked like it worked.** It went to a new board named like the person's
  ([WB-10](10-unknown-board-id-refuses.md)), so there was no refusal to send the agent back to
  the catalogue.
- **The strong guidance is private to one context and one agent program.** Workers teaches
  `boardPlace` well in `examples/contexts/brian/contexts/workers/board-guidance.ts:78,120`. That
  text reaches only a pi Worker, through pi-only `--skill` launch files. Any other context that
  mounts `boardActions`, and any other agent program, gets only the neutral text above.

Evidence (whiteboard):
[wb-02-existing-box.png](../evidence/2026-09-23-live/wb-02-existing-box.png),
[wb-02-patch-by-board-name.png](../evidence/2026-09-23-live/wb-02-patch-by-board-name.png),
[wb-02-approve-patch.webm](../evidence/2026-09-23-live/wb-02-approve-patch.webm); for the contrast,
[wb-03-approve1.png](../evidence/2026-09-23-live/wb-03-approve1.png) (`tend tools | grep -i flowchart`).

## Outcome

An agent asked to put a shape beside, below or to the right of an existing one uses the
placement helper on the person's board, without being told the helper's name. Whatever
guidance does that is Tend's own (the board is Tend's, [concepts](../../concepts.md)). It reaches
every agent program through the same channel as the rest of the board guidance, not one
context's pi skill.

## Acceptance criteria

- [ ] The board guidance every agent receives names the placement call exactly as the catalogue
  lists it, and says when to prefer it over a raw `board.patch`: any "beside / below / right of"
  request. Proof: an assertion on `TEND_BOARD_SKILL` (and on the Claude Code guidance built from it).
- [ ] A context that mounts the board actions but has no guidance of its own still leads the agent
  to placement. Proof: the rendered guidance for such a context, in a test.
- [ ] Live proof: the WB-02 try-it, repeated with a real non-pi agent in a context without
  Workers' `board-guidance.ts`, calls the placement helper and lands on the person's board.
  Screenshots and the reviewed command go under `../evidence/`.

## Open questions / prerequisites

- **Where placement lives.** [ST-08](../../stations/issues/08-board-authoring-is-tends.md) moves
  `boardPlace` and `boardFlowchart` into Tend as SDK-provided actions every context gets. After
  that the guidance can name a fixed Tend call instead of `actions.<context>.boardPlace`. Doing
  this before ST-08 means naming a per-context call now and renaming it later. The fix here is
  small either way. The builder decides whether to wait, and says so.
- **The Board project** now has a [spec](../../board/spec.md) and owns agent
  drawings. This Whiteboard follow-up stays linked from BD-36 and BD-31 until
  its explicit live non-pi proof is complete.

## Comments

2026-09-23 — Filed from the WB-02 live try-it. It reopens WB-02 on agent discoverability.

2026-09-23 — [BD-36](../../board/issues/36-guidance-checks-content.md) rewrites the same "After you draw" guidance section; land this ticket first or together. [BD-31](../../board/issues/31-beside-avoids-everything.md) makes the placement helper avoid ink, text and file cards, so the helper an agent finds lands clear.

2026-09-24 — PR #377 landed the kit `boardPlace` action, exact catalogue name
in the shared board guidance, and rendered context-guidance tests. The
real-daemon board-authoring acceptance proves action registration. This ticket
stays open for its explicit live non-pi Tend adapter try-it in a context without
Workers-specific guidance; the historical Claude CLI bridge is not that proof.

2026-11-04 — Done by [UPK-345](../../upkeep/issues/345-agents-find-boardplace-and-it-places-beside-a-page.md) (R-477, the commit that adds that ticket): the tend skill and tend-pages name `actions.<station>.boardPlace` near the top and say when x and y are right; board.patch names it beside x and y; boardPlace takes an html page as its anchor. The live non-pi try-it was report 199's agent finding it missing.

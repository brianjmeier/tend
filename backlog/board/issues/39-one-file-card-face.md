# BD-39 — The file card looks the same in the agent's image and on the canvas

ID: BD-39
Status: ready-for-agent
Type: bug
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "the file card the agent sees differs"
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

In the agent's image a file card prints "board-route.ts  lines 214–232" over "…v-brian ·
tend/packages/boards/src", cutting the machine's name from the front. On the canvas the same card
shows a monospace name with right-aligned lines, shortened from the other end, in a tighter box.
Agents placing notes beside cards judge the fit from a face Brian never sees. The SVG lays cards out
in `board-svg.ts:143-160` (`fileCardLines`, `fitFromHead`); the canvas does its own layout with
`FILE_CARD_NAME_PX` and `FILE_CARD_SOURCE_PX` (`BoardCanvas.tsx`, around `:920-955`).

Evidence: [agent-image/08-file-card-notes.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/08-file-card-notes.agent-image.png), [shots/08-file-card-notes.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/08-file-card-notes.desk.png).

## Outcome

The file card's face (lines, truncation rule, sizes) is one layout in `packages/boards` beside
`boxTextLines`, and both the SVG image and the canvas call it. A long path is shortened in the middle,
so the machine and the file name both survive.

## Acceptance criteria

- [ ] The SVG image and the canvas produce the same lines (breaks and truncation) for a shared fixture
  card; glyph metrics are BD-34's job. Proof:
  `board-svg.test.ts` and `BoardCanvas.test.tsx` on the same fixture.
- [ ] Middle truncation keeps "dev-brian" and the file name. Proof: unit test of the shared layout.
- [ ] Visual proof: fixture 08's agent image beside the desk screenshot.

## Scope and non-goals

The "changed" flag belongs to WB-04.

## Existing tickets

Shares the card face with [WB-04](../../whiteboard/issues/04-file-evidence-cards.md) (B15: current lines plus
a "changed" flag); whichever lands second rebases onto the other. [DK-04](../../desk/issues/04-cards-are-a-drag.md)
built the card. The lines come from one layout after this ticket. Their glyphs match between the two
renderers once [BD-34](34-real-glyph-widths.md) draws both in one font.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. "The same lines" means the same breaks and truncation; identical glyphs wait on BD-34's single font.

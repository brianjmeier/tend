# BD-20 — The selection island is finger-sized on iPad and keeps clear of the board's own chrome

ID: BD-20
Status: ready-for-agent
Type: bug
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 7 (island half); agent-drawings audit, last finding (selection bar half)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

On a 1366×1024 iPad the island's colour swatches are 14×14 px (`IslandSwatch size-[14px]`,
`packages/kit/src/board.tsx:73`) and the S/M/L/B keys 17×19 px; the touch flag only enlarges the tool
strip and tabs (`:561-580`). After a touch move of a node near the top, the selection bar sits over
the board tabs and the fit/zoom pill.

Evidence: [ipad-touch--02-tapped-intake.png](../evidence/2026-09-23-audit/manipulation/ipad-touch--02-tapped-intake.png), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("swatch 14x14, size key
17x19"), [shots/touch-move-ipad-after.png](../evidence/2026-09-23-audit/agent-drawings/shots/touch-move-ipad-after.png).

## Outcome

With a touch or pen pointer, the island's swatches and keys are at least 32 px, with a 44 px hit
area. The island is placed so it never overlaps the board tabs or the zoom pill, flipping below the
selection when there is no room above.

## Acceptance criteria

- [ ] `Island` with `touch` renders every swatch and key at 32×32 px or more with 44 px hit areas. Proof:
  `packages/kit/src/kit.test.tsx` (or a new `board.test.tsx`).
- [ ] A pure placement function given the selection box and the chrome rects never returns a rect that
  intersects them, and flips below when above is blocked. Proof: unit test beside it.
- [ ] `design-system.test.ts` and the contrast tests stay green.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: iPad landscape and portrait screenshots with a selection near the top; desk unchanged.

## Scope and non-goals

Handles are [BD-10](10-hit-areas-in-screen-pixels.md).

## Existing tickets

Takes the selection-bar half of the agent-drawings audit's last finding; BD-04 takes the default-tool half.

## Defaults taken

32 px visual and 44 px hit size on touch, constants in the kit.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

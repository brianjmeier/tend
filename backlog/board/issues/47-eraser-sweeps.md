# BD-47 — The eraser catches a fast swipe and shows its reach

ID: BD-47
Status: ready-for-agent
Type: bug
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none (soft: [BD-10](10-hit-areas-in-screen-pixels.md) and [BD-43](43-wet-ink-layer.md); see Scope)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 6
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

A quick erasing swipe across a line leaves it untouched (5 samples 30 px apart: 14 shapes → 14); only a
slow drag removes it (30 samples 3 px apart: 14 → 13). Erasing tests reach around each sample point
(`pen.ts:769-772`, `:834-839`, `:892-896`) with `LINE_REACH` 6, so at 60 Hz a 1 800 px/s swipe has five
times the reach between samples. There is no eraser ring.

Evidence: [eraser.png](../evidence/2026-09-23-audit/pencil/eraser.png) (line 1 survives), [eraser.webm](../evidence/2026-09-23-audit/pencil/eraser.webm), [ipad-pen--07-erased.png](../evidence/2026-09-23-audit/manipulation/ipad-pen--07-erased.png).

## Outcome

Erasing tests the swept segment from the previous sample to this one against path segments, box
outlines and routes, with BD-10's screen-pixel reach and BD-43's coalesced samples. A ring at the tip
shows the reach while erasing. One undo restores everything a single stroke erased.

## Acceptance criteria

- [ ] A 5-sample swipe with 30 px gaps across a line removes it; a parallel pass farther than the reach
  does not. Proof: `pen.test.ts`, failing on main.
- [ ] A ring element is present during an erase gesture. Proof: `BoardCanvas.test.tsx`.
- [ ] One ⌘Z restores all shapes erased in one stroke. Proof: `history.test.ts`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure and tilt) on iPad landscape and portrait, video and screenshots: a fast swipe across two lines; desk mouse too.
- [ ] The PR adds BD-02's `eraser` scenario, ported from the audit. On main it exits non-zero with the
  fact in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof:
  the scenario's output.

## Scope and non-goals

Whole shapes only; splitting a path at the erased span is not in this ticket.

Two dependencies are soft. Before [BD-10](10-hit-areas-in-screen-pixels.md) lands, the reach is
`LINE_REACH` in board units. Before [BD-43](43-wet-ink-layer.md) lands, the samples are one per pointer
event. The swept-segment test fixes the fast swipe either way, and each dependency sharpens it when it
lands.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR does (criterion added).

2026-09-23 — Revised after the spec review. BD-10 and BD-43 are marked as soft dependencies, with their fallbacks (board-unit reach, per-event samples).

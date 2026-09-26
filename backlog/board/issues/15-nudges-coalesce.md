# BD-15 — A burst of nudges is one undo step

ID: BD-15
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "nudges not coalesced"
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Seven arrow-key presses need seven ⌘Z. Each nudge calls `patch()`, which records a history entry and
sends a revision (`BoardCanvas.tsx:1859-1863`; `history.ts:146-152`), so holding a key floods the
daemon with one revision per auto-repeat.

Evidence: [desktop-move--06-nudged.png](../evidence/2026-09-23-audit/manipulation/desktop-move--06-nudged.png), [desktop-move--07-after-undo-nudges.png](../evidence/2026-09-23-audit/manipulation/desktop-move--07-after-undo-nudges.png),
[desktop-move.webm](../evidence/2026-09-23-audit/manipulation/desktop-move.webm) (14–20 s), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("undos needed … 7").

## Outcome

Consecutive nudges of the same selection within 500 ms merge into one history entry whose inverse
restores the first position. Key-repeat nudges send at most one patch per animation frame.

## Acceptance criteria

- [ ] Two nudge entries for the same ids within 500 ms become one entry; different ids, or more than
  500 ms apart, stay separate. Proof: `history.test.ts`.
- [ ] Twenty ArrowRight keydowns within one frame send at most two patches. Proof: `BoardCanvas.test.tsx`
  with the kit's injected clock.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): seven nudges, then one ⌘Z returns the box.

## Scope and non-goals

Only nudges merge; other edits keep one entry each.

## Existing tickets

None.

## Defaults taken

A 500 ms merge window, as a constant.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

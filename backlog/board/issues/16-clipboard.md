# BD-16 — Copy, cut and paste shapes, within a board and across boards

ID: BD-16
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "missing table-stakes commands" (clipboard)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

⌘C, ⌘X and ⌘V do nothing, so shapes cannot move between boards. `sheetCommandOf`
(`packages/renderer/src/sheet/sheet-keys.ts:86-118`) has no clipboard command, and there is no
serialisation of `BoardShape`.

Evidence: [desktop-undo.webm](../evidence/2026-09-23-audit/manipulation/desktop-undo.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("⌘C ⌘V → shapes: 14 (no clipboard
support)").

## Outcome

⌘C and ⌘X write the selection to the system clipboard as `text/plain` JSON: a versioned envelope of
shapes whose anchors are rewritten the way `duplicateOps` does. ⌘V pastes at the cursor (or offset
from the view centre when the cursor is off the sheet) with fresh ids. Arrows between pasted shapes
stay bound to the copies, and the pasted shapes become the selection. Pasting plain text creates a
text shape. Each paste is one patch and one undo step.

## Acceptance criteria

- [ ] ⌘C, ⌘X and ⌘V map to copy, cut and paste, and not while a text editor has focus. Proof:
  `sheet-keys.test.ts`.
- [ ] Serialise then parse round-trips; ids are fresh; an arrow between two copied boxes points at the
  new ids; an arrow whose other end was not copied keeps a free point; an unknown envelope version
  pastes nothing; plain text becomes a text shape. Proof: a new `clipboard.test.ts`.
- [ ] A paste is one patch and one ⌘Z. Proof: `history.test.ts`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): copy two boxes and their arrow on "rollout", paste on "scratch". iPad proof comes
  with [BD-18](18-context-menu.md)'s menu.

## Scope and non-goals

No images or files on paste (they would be new shape kinds), no rich cross-app formats.

## Existing tickets

None.

## Defaults taken

The envelope is `{"tend-board": 1, "shapes": [...]}` in `text/plain`. It lives only in the renderer and
is easy to change.

**The alternative, for Brian to pick.** tldraw and Figma put the structured payload in `text/html` and
readable text (the labels) in `text/plain`. Then ⌘V into a text field elsewhere pastes the words, not a
JSON blob. It is the same envelope written under a second MIME type, and switching changes only the copy
and paste functions.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Notes the `text/html` alternative, so that ⌘V elsewhere pastes labels rather than JSON.

# BD-17 — Alt-drag duplicates, and the bracket keys restack

ID: BD-17
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "missing table-stakes commands" (alt-drag, z-order)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

Alt-dragging "rank" moves it (shapes 12 → 12), and ⌘] / ⌘[ do nothing. The patch already carries
what restacking needs: `add` takes an index `at`, and a `remove` then `add` of the same id in one patch
is accepted (`apps/daemon/src/sessions/session-boards.ts:148-152`, `:508-523`, `:559`).

Evidence: [desktop-undo.webm](../evidence/2026-09-23-audit/manipulation/desktop-undo.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("alt-drag rank: shapes 12 → 12",
"z-order keys: none").

## Outcome

⌥ held when a move starts duplicates the selection (`duplicateOps`) and moves the copies. ⌘] and ⌘[
bring forward or send backward one step, and ⌘⇧] and ⌘⇧[ go to the front or back. Each is one patch of
`remove` + `add … at`, with one undo step, and arrows stay bound.

## Acceptance criteria

- [ ] An ⌥-move produces `add`s of offset copies and leaves the originals untouched. Proof: `pen.test.ts`.
- [ ] A pure restack function orders the ids as expected for all four commands and keeps arrows bound;
  the daemon accepts the patch. Proof: `pen.test.ts` plus a `session-boards` case for remove-then-add
  of a shape that an arrow anchors to.
- [ ] The four keys map in `sheet-keys.test.ts`; one ⌘Z undoes each. Proof: `history.test.ts`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): ⌥-drag "rank", then bring the copy behind "deliver".

## Scope and non-goals

No new patch op and no layers panel.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

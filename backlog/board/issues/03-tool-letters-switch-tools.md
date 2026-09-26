# BD-03 — Tool letters switch tools; a keypress never replaces a shape's text

ID: BD-03
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-01](01-harness-mounts-once.md) (proof only)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 1 (blocker)
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

With exactly one shape selected, every printable key opens the text editor with that key as the
editor's whole value. Tool letters are included, so a keyboard user's first tool switch destroys
a label: with "rank" selected, R opened the editor with value "r" and Enter rewrote the label to "r".

Cause: `onKey` in `packages/renderer/src/boards/BoardCanvas.tsx:1808-1818` checks
`event.key.length === 1 && selection.size === 1` and calls `openEditorOn(only, key)` before the
`switch (command.kind)`. It exempts only `fit` and `actual`, so the letters `sheetCommandOf` maps to
tools and colours never reach `pickTool`.

Evidence: [desktop-select--00-letter-key-hijacked.png](../evidence/2026-09-23-audit/manipulation/desktop-select--00-letter-key-hijacked.png), [desktop-text--05-type-replaces.png](../evidence/2026-09-23-audit/manipulation/desktop-text--05-type-replaces.png),
[desktop-select.webm](../evidence/2026-09-23-audit/manipulation/desktop-select.webm) (first 3 s), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("press R with rank selected → …
value="r"").

## Outcome

V, H, S, R, D, O, A, L, P, T, E, C and the digits do what the tool strip says, whatever is selected.
Enter or a double-click opens the editor with the shape's existing text. No keypress replaces a
label.

## Acceptance criteria

- [ ] With a box selected, each key that `sheetCommandOf` maps (`packages/renderer/src/sheet/sheet-keys.ts`)
  runs its command and leaves the box's text unchanged. Proof: a table-driven case in
  `BoardCanvas.test.tsx` that fails on main.
- [ ] A printable key that maps to no command (for example "x") does not open the editor either.
  Proof: the same test.
- [ ] Enter on one selected box still opens the editor holding its current text. Proof: existing
  or new `BoardCanvas.test.tsx` case.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): select "rank", press R, draw a rectangle; "rank" keeps its label.
- [ ] The PR adds BD-02's `letter-key` scenario, ported from the audit. On main it exits non-zero with the
  fact in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof:
  the scenario's output.

## Scope and non-goals

Keyboard routing only. If #289 (HTML shapes and board comments) lands first, its comment-tool key
joins the same set of keys that never open the editor.

## Existing tickets

None.

## Defaults taken

Type-to-replace is dropped entirely, as in Figma, tldraw and Excalidraw. If Brian wants
type-to-edit back for keys that map to no command, it is one branch to restore.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR does (criterion added).

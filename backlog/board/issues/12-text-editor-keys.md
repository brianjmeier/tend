# BD-12 — The text editor selects its text, Enter adds a line, and a double-click on empty sheet writes text

ID: BD-12
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "caret at start, Enter commits" and part of "missing commands"
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Double-clicking a box puts the caret at position 0, so typing prepends. Plain Enter commits, and a
second line needs Shift+Enter, although most labels in the fixtures have two lines
(`BoardCanvas.tsx:2623-2652`: autofocus with no selection; Enter → `commitEditor`). A double-click on
empty sheet creates nothing.

Evidence: [desktop-text--01-editor-open.png](../evidence/2026-09-23-audit/manipulation/desktop-text--01-editor-open.png), [desktop-text--04-shift-enter.png](../evidence/2026-09-23-audit/manipulation/desktop-text--04-shift-enter.png),
[desktop-select--06-dblclick-empty.png](../evidence/2026-09-23-audit/manipulation/desktop-select--06-dblclick-empty.png), [desktop-text.webm](../evidence/2026-09-23-audit/manipulation/desktop-text.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

The editor opens with all its text selected. Enter inserts a newline. ⌘/Ctrl+Enter and clicking away
commit, and Esc cancels as today. A double-click on empty sheet under Select creates a text shape
there and opens its editor; committing it empty adds nothing. Arrow-label editing uses the same keys.

On iPad the on-screen keyboard has no ⌘. There, return adds a line and tapping away commits; a hardware
keyboard's ⌘Enter commits too. A tap that commits an edit does only that: it starts no gesture and
selects nothing.

## Acceptance criteria

- [ ] On open, `selectionStart` is 0 and `selectionEnd` is the text length. Proof: `BoardCanvas.test.tsx`.
- [ ] Enter inserts `\n` and keeps the editor open; ⌘Enter commits; blur commits; Esc cancels. Proof:
  `BoardCanvas.test.tsx`.
- [ ] With the editor opened by touch or pen, a pointerdown on empty sheet commits and starts no gesture,
  and the on-screen keyboard's return (`Enter` with no modifier) adds `\n`. Proof: `BoardTouch.test.tsx`.
- [ ] A double-click on empty sheet adds a text shape and opens its editor, and an empty commit leaves
  the board unchanged. Proof: `BoardCanvas.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots. Desk: edit a two-line label, then write a free label with a double-click. iPad touch and
  pen: edit a two-line label with return for the new line, and commit by tapping empty sheet.

## Scope and non-goals

The type-to-edit path is removed by [BD-03](03-tool-letters-switch-tools.md).

## Existing tickets

None.

## Defaults taken

Enter adds a line and ⌘Enter commits (Excalidraw, tldraw); Esc still cancels. The key map is one
handler, easy to flip if Brian prefers Enter to commit.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. ⌘Enter does not exist on the iPad's on-screen keyboard, so committing by tapping away is now specified and proven on iPad touch and pen.

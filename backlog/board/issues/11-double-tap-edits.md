# BD-11 — A double-tap edits a shape's text on touch

ID: BD-11
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "no touch path to edit text"
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

On iPad a box's label cannot be edited with a finger or the Pencil. Only the browser's `dblclick`
opens the editor (`BoardCanvas.tsx:2221-2229`), Chromium's touch emulation did not synthesise one from
two taps, and `touchUp` (`:2071-2080`) keeps no tap timing. Double-tapping "rank" opened nothing.

Evidence: [ipad-touch--07-double-tap.png](../evidence/2026-09-23-audit/manipulation/ipad-touch--07-double-tap.png), [ipad-touch.webm](../evidence/2026-09-23-audit/manipulation/ipad-touch.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md)
("double-tap rank → editor: 0").

## Outcome

A second still tap by a finger on the same shape, within 300 ms and 10 px of the first, opens the
shape's editor in any tool, and the on-screen keyboard can type into it. Taps follow
[BD-44](44-palm-rejection.md)'s touch model.

A pen double-tap opens the editor only when the pen's tool is not an ink tool: Select before
[BD-45](45-pen-keeps-its-tool.md), Lasso after it. In Pencil, Smart or Eraser, two quick pen taps are two
dots of ink, as [BD-04](04-opens-in-select.md) states.

An edit commits in either of these ways:

- tapping away (blur), as today;
- ⌘Enter on a hardware keyboard ([BD-12](12-text-editor-keys.md)).

Esc on a hardware keyboard cancels. The on-screen keyboard's return key commits today, and it adds a
line once BD-12 lands.

## Acceptance criteria

- [ ] Two touch taps on a box 200 ms apart open the editor with its text; 400 ms apart they do not. Proof:
  `BoardTouch.test.tsx`.
- [ ] Two pen taps 200 ms apart open the editor under Select; with the Pencil tool they add two dots and
  open nothing. Proof: `BoardTouch.test.tsx`.
- [ ] After a double-tap edit, a tap on empty sheet commits the typed text as one `set` and one undo step.
  Proof: `BoardTouch.test.tsx`.
- [ ] A double-tap that the browser also reports as `dblclick` opens one editor, not two. Proof:
  `BoardTouch.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (iPad touch, and pen under Select): double-tap "rank", type (CDP `Input.insertText`
  standing in for the on-screen keyboard), tap empty sheet, and the label shows the new text. Then, with
  Pencil, two pen taps beside "rank" leave two dots. The real-keyboard check is part of
  [BD-52](52-pencil-probe-runs.md).

## Scope and non-goals

Long-press is [BD-18](18-context-menu.md).

## Existing tickets

None.

## Defaults taken

300 ms and 10 px, as constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. The pen double-tap now opens an editor only outside an ink tool. The ticket says how an edit commits on iPad (tap away; ⌘Enter on a hardware keyboard), and proves tap-away.

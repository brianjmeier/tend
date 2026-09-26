# BD-18 — A context menu on right-click and long-press

ID: BD-18
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-16](16-clipboard.md), [BD-17](17-alt-drag-and-restack.md), [BD-44](44-palm-rejection.md) (the pending-touch model)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, findings "missing table-stakes commands" (context menu) and "no touch path" (long-press)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Right-click on a shape shows no menu, and a long-press on iPad does nothing. The selection island is
the only place actions live, which leaves a finger without copy, paste or restack.

Evidence: [desktop-select--08-right-click.png](../evidence/2026-09-23-audit/manipulation/desktop-select--08-right-click.png), [ipad-touch.webm](../evidence/2026-09-23-audit/manipulation/ipad-touch.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md)
("right-click intake → menus: 0"), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("long-press gate → menus 0").

## Outcome

Right-click, or a still 500 ms press by a finger (under 10 px of travel), selects the shape under it if
it is not already selected and opens a menu at the pointer. A pen long-press does the same only when the
pen's tool is not an ink tool: Select before [BD-45](45-pen-keeps-its-tool.md), Lasso after it. In
Pencil, Smart or Eraser a held pen is ink, as [BD-04](04-opens-in-select.md) states.

The menu is built from the island's verbs (`packages/renderer/src/sheet/island-verbs.ts`) plus Copy, Cut,
Paste, Duplicate, Bring to front, Send to back and Delete. On empty sheet it offers Paste, Select all and
Fit.

A long-press follows the touch model that [BD-44](44-palm-rejection.md) sets (the spec's
[input model](../spec.md#one-input-model)). A still touch is pending until one of two things happens:

- it reaches 500 ms without moving 10 px, and the menu opens;
- it moves past the slop first, and it moves the shape under it, or pans on empty sheet.

BD-44's 80 ms deferral applies only to a pan that movement started. A long-press therefore never starts
a marquee, a move or a pan.

## Acceptance criteria

- [ ] Right-click opens the menu with those items, and each item runs the same command as its key.
  Proof: `BoardCanvas.test.tsx`.
- [ ] A 500 ms still finger press opens the menu; a 300 ms press, or one that moves 12 px, does not; a
  finger held still for 499 ms leaves the camera and the board unchanged. Proof: `BoardTouch.test.tsx`
  with the injected clock.
- [ ] A 500 ms still pen press opens the menu under Select (or Lasso); with Pencil it opens nothing and
  leaves one dot. Proof: `BoardTouch.test.tsx` with the injected clock.
- [ ] The menu works from the keyboard (arrow keys, Enter, Esc) through the kit's overlay component.
  Proof: `BoardCanvas.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk right-click; iPad finger long-press, and pen long-press under Select, then Copy and Paste on another board.

## Scope and non-goals

No action beyond the existing commands; the kit's menu component, no new one.

## Existing tickets

None.

## Defaults taken

500 ms and 10 px, as constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. A pen in an ink tool is exempt from the long-press. The timing now follows BD-44's single touch model (pending until 500 ms or until it moves), so BD-44's 80 ms deferral no longer turns a still finger into a pan.

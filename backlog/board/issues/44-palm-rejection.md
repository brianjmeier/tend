# BD-44 — A resting palm never marks the sheet or pans it

ID: BD-44
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 4
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

On every page load, the first thing a resting hand does is make a stroke. Before a pen has been seen,
the palm draws a mark (one path from a 30×40 px contact). Once a pen has been seen, the palm pans the
board under the hand as the Pencil comes down, so the first stroke lands offset. A finger that lands
while the pen is down is correctly ignored.

Cause: `penSeen` is a per-mount ref (`BoardCanvas.tsx:1465`). A touch before it is set draws, and after
it is set a finger on empty sheet starts a pan at touchstart (`:2027-2046`). `dropTouchHand` cancels only
once the pen arrives (`:2086`). Nothing looks at the contact's size or timing.

Evidence: [palm.png](../evidence/2026-09-23-audit/pencil/palm.png), [palm.webm](../evidence/2026-09-23-audit/pencil/palm.webm), [frame-palm-5s.png](../evidence/2026-09-23-audit/pencil/frame-palm-5s.png), [ipad-pen--04-palm.png](../evidence/2026-09-23-audit/manipulation/ipad-pen--04-palm.png),
[report.json](../evidence/2026-09-23-audit/pencil/report.json) ("afterPalmBeforeAnyPen 13", "cameraMovedByPalmBeforePen true").

## Outcome

"A pen has been seen" is remembered per device in the board preferences, so on a Pencil device fingers
never ink, even on a fresh page. A touch is a palm when its `width` or its `height` is **36 px or
more** (the bound is inclusive). A palm is ignored for its whole life.

This ticket also sets the one gesture model for a finger touch. [BD-18](18-context-menu.md)'s long-press
and [BD-11](11-double-tap-edits.md)'s double-tap share it, and it is written out in the spec's
[input model](../spec.md#one-input-model):

1. A touch that lands is **pending**, and nothing moves.
2. If it moves past the touch slop (10 screen px), it **starts**. On a shape it moves the shape; on empty
   sheet it pans, once a pen has been seen. A pan that movement starts begins no earlier than 80 ms after
   the touch landed, so the camera does not move under a hand that is about to put the Pencil down. The
   80 ms deferral applies only to pans that movement starts.
3. If it stays still for 500 ms, it is a **long-press** (BD-18's menu; until BD-18 lands, nothing
   happens).
4. If it lifts, still, before 500 ms, it is a **tap**: a pick, or half of BD-11's double-tap.
5. A pen that touches while a finger is pending **cancels** the finger: no pan, no pick and no menu, and
   the camera does not move.

## Acceptance criteria

- [ ] A 30×40 touch makes no shape and no pan. A 36×20 touch is ignored too, because 36 is the inclusive
  bound. A 20×24 fingertip pans. Proof: `BoardTouch.test.tsx`, failing on main.
- [ ] With the pen-seen preference stored by an earlier mount, a finger drag on empty sheet pans rather
  than draws. Proof: `BoardTouch.test.tsx` and `board-preferences.test.ts` (storage that throws falls back
  to "not seen").
- [ ] A finger that lands 40 ms before a pen leaves the camera unchanged. A finger that moves 30 px within
  its first 50 ms starts panning at 80 ms, not before. A still finger held for 300 ms moves nothing. Proof:
  `BoardTouch.test.tsx` with the injected clock.
- [ ] The PR adds BD-02's `palm` scenario, ported from the audit. On main it exits non-zero with the fact
  in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof: the scenario's
  output.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with
  pressure and tilt) on iPad landscape and portrait, with video and screenshots: a palm rest, then a pen
  stroke. Device proof on Brian's iPad in Safari is recorded by [BD-52](52-pencil-probe-runs.md).

## Scope and non-goals

The pen's own tool is [BD-45](45-pen-keeps-its-tool.md). The long-press menu is
[BD-18](18-context-menu.md); this ticket only leaves a still touch pending.

## Existing tickets

None.

## Defaults taken

- The palm threshold is 36 px, inclusive, tested on the larger of `width` and `height`. It sits between a
  fingertip (the test's 20×24) and the audit's 30×40 palm contact. [BD-52](52-pencil-probe-runs.md)'s
  first run replaces it with the widths Safari reports for Brian's fingertip and palm.
- The touch slop is 10 screen px, and the pan deferral is 80 ms.

All three are constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review:

- The threshold is now inclusive and set at 36 px. At 40 px, the 30×40 criterion sat exactly on the bound.
- The touch gesture model is now stated once, shared with BD-18 and BD-11. The 80 ms deferral applies
  only to pans that movement starts, so a still touch stays pending until 500 ms.
- Device proof moves to BD-52 (the runs split from BD-42).

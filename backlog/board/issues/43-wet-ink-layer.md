# BD-43 — Wet ink is drawn outside React, from every coalesced sample

ID: BD-43
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-05](05-drag-renders-what-moved.md), [BD-41](41-solid-ink.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 1 (blocker)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Drawing with the Pencil feels a frame or more behind the tip and stutters as the board grows. Every
pointermove becomes React state on the root canvas (`onPointerMove`, `BoardCanvas.tsx:2133-2157`;
`holdGesture` → `setGesture`, `:1784-1787`), with `getBoundingClientRect` per event (`:1712-1717`) and
a copy of the whole points array (`pen.ts:832-833`). Every sample therefore costs a full-board reconcile.
`getCoalescedEvents`, `getPredictedEvents` and `pointerrawupdate` are never used, so on a real iPad only
about one sample per frame reaches the app, and fast handwriting comes out polygonal.

Measured in emulation (the handler itself costs about 0.2 ms; the render is the cost): 13 shapes at
120 Hz, event-to-DOM mean 15 ms, p95 42 ms; 134 shapes at 120 Hz, mean 27, p95 97, max 192 ms with 21
long tasks; 134 shapes at 240 Hz, mean 49, p95 162 ms with long tasks up to 290 ms and half the frames
over 33 ms. The preview DOM updated on 119 of 120 frames.

Evidence: [stream.png](../evidence/2026-09-23-audit/pencil/stream.png), [stream-heavy.png](../evidence/2026-09-23-audit/pencil/stream-heavy.png), [pen-stroke.webm](../evidence/2026-09-23-audit/pencil/pen-stroke.webm), [report.json](../evidence/2026-09-23-audit/pencil/report.json),
[report2.json](../evidence/2026-09-23-audit/pencil/report2.json), [bench.mjs](../evidence/2026-09-23-audit/pencil/bench.mjs), [bench2.mjs](../evidence/2026-09-23-audit/pencil/bench2.mjs).

## Outcome

While inking, the stroke lives in a ref and a dedicated wet layer (one `<path>` owned by a ref), which is
appended once per animation frame from `event.getCoalescedEvents?.() ?? [event]`. A faint tail comes from
`getPredictedEvents?.()` and is replaced every frame. The sheet's rect is read once per gesture. React
state changes only at pen-down and pen-up, and pen-up sends one `add` as today. The eraser and the smart
pencil capture through the same path.

## Acceptance criteria

- [ ] During a 100-move pen stroke the canvas renders at most twice (down and up), and the wet path's `d`
  grows each frame. Proof: `BoardCanvas.test.tsx` with a render counter.
- [ ] A pointermove whose `getCoalescedEvents` returns 4 samples adds 4 points, and predicted points never
  reach the committed path. Proof: `BoardCanvas.test.tsx` with stub events.
- [ ] Frame proof with BD-02's timing helper (`--prod`, iPad landscape, 134-shape board, 120 Hz and 240 Hz
  pen streams): p95 event-to-DOM of 16.7 ms or less at 120 Hz and no long task over 50 ms during a
  stroke. The audit's numbers are recorded beside the new ones.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure and tilt) on iPad landscape and portrait, video and screenshots: handwriting on a 134-shape board. Device proof on Brian's iPad in Safari is recorded by [BD-52](52-pencil-probe-runs.md).
- [ ] The PR extends BD-41's `pen-stroke` scenario with BD-02's timing helper, at 134 shapes and at
  120 Hz and 240 Hz. On main it exits non-zero with the audit's p95; with the change it exits 0. Both
  outputs are pasted here. Proof: the scenario's output.

## Scope and non-goals

No variable width (BD-49) and no palm logic (BD-44).

## Existing tickets

None.

## Defaults taken

The predicted tail is drawn at half opacity and dropped each frame; a constant.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR extends BD-41's (criterion added). Device proof moves to BD-52 (the runs, split from BD-42).

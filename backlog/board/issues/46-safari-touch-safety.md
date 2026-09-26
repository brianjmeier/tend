# BD-46 — Safari cannot scroll, zoom or call out the page from the board's chrome

ID: BD-46
Status: ready-for-agent
Type: bug
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding "Safari touch CSS is only on the svg"
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Swipes that start on the board's tab pill, zoom pill, island or tool strip can scroll or rubber-band the
page, and a pinch on the strip can zoom the whole page in Safari; long-press callouts are not suppressed
outside the drawing. Only the svg has `touch-none select-none` (`BoardCanvas.tsx:2387`); html, body and
`#root` keep `overscroll-behavior: auto`; the mobile root is `overflow-y-auto touch-manipulation`
(`apps/mobile/web/index.html:27`); `-webkit-touch-callout` appears nowhere, and Safari ignores
`user-scalable=no`.

Evidence: the audit's computed-style survey, [explore.mjs](../evidence/2026-09-23-audit/pencil/explore.mjs), run on iPad landscape and portrait
(svg `touch-action: none`; html, body and `#root` `overscroll-behavior: auto`; no `-webkit-touch-callout`).

## Outcome

The sheet section (`[data-sheet]`) has `touch-action: none`, `-webkit-touch-callout: none` and
`user-select: none`, with text inputs inside it still selectable. The mobile page's html, body and root
have `overscroll-behavior: none`, and Safari's `gesturestart` is prevented on the sheet.

## Acceptance criteria

- [ ] The sheet and the mobile page carry those computed styles, and the text editor's textarea is still
  selectable. Proof: a DOM test in `BoardCanvas.test.tsx` and one for the mobile entry.
- [ ] A swipe that starts on the tab pill leaves the page's scroll at 0. Proof: a BD-02 iPad scenario. The
  real rubber-band and pinch check is in [BD-52](52-pencil-probe-runs.md)'s second run.

## Scope and non-goals

The mobile page's other surfaces keep their scrolling.

## Existing tickets

Touches the same page as [DK-06](../../desk/issues/06-ipad.md) (the desk on iPad, built); its screenshots are re-checked.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Device proof moves to BD-52 (the runs, split from BD-42).

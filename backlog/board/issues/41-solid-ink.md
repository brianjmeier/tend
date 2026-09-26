# BD-41 — Ink is drawn solid while the pen is down

ID: BD-41
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 2; direct-manipulation audit, finding 9 (preview half)
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Every stroke looks like a dashed grey guide line until the pen lifts, then snaps to a solid line, so
the eye sees a flicker on every stroke. The stroke preview goes through `Shape preview`
(`BoardCanvas.tsx:2231-2235`), and previews get `strokeDasharray: "4 3"` (`:1063`), the treatment meant
for boxes and lines that are not shapes yet.

Evidence: [pen-stroke-mid.png](../evidence/2026-09-23-audit/pencil/pen-stroke-mid.png) (computed dasharray "4px, 3px") against [pen-stroke-done.png](../evidence/2026-09-23-audit/pencil/pen-stroke-done.png),
[pen-stroke.webm](../evidence/2026-09-23-audit/pencil/pen-stroke.webm), [frame-palm-5s.png](../evidence/2026-09-23-audit/pencil/frame-palm-5s.png), [ipad-pen--02-pen-stroke-mid.png](../evidence/2026-09-23-audit/manipulation/ipad-pen--02-pen-stroke-mid.png) against
[ipad-pen--03-pen-stroke-done.png](../evidence/2026-09-23-audit/manipulation/ipad-pen--03-pen-stroke-done.png), [ipad-pen.webm](../evidence/2026-09-23-audit/manipulation/ipad-pen.webm).

## Outcome

A path preview is drawn solid, in the stroke's final colour and width, and ignores pointer events.
Dashes stay only on box, line and arrow creation previews and on the marquee.

## Acceptance criteria

- [ ] During a pencil stroke the preview has no `stroke-dasharray`, and its colour and width equal those of
  the committed path; a rectangle preview is still dashed. Proof: `BoardCanvas.test.tsx`, failing on main.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure and tilt) on iPad landscape and portrait, video and screenshots: a mid-stroke frame shows solid ink. Desk mouse with the pencil tool too.
- [ ] The PR adds BD-02's `pen-stroke` scenario, ported from the audit. On main it exits non-zero with the
  fact in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof:
  the scenario's output.

## Scope and non-goals

Rendering only; how samples are captured is [BD-43](43-wet-ink-layer.md). This lands first as a quick win.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR does (criterion added).

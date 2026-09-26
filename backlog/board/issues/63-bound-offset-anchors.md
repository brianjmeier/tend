# BD-63 — A connector can attach at an offset on a native shape

ID: BD-63
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-26
Spec: [Board](../spec.md)
Blocked by: [BD-58](58-arrow-ends-and-dash.md) (shared line and arrow end rendering)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Today a `BoardAnchor` is a free point or a shape ID. A shape ID attaches at the shape's centre/edge toward the other end. A sequence diagram needs several messages at different heights on one participant and a lifeline whose top and bottom follow that participant when the header moves. Free points become detached; a plain shape ID collapses the messages together. This is generic geometry, useful beyond Mermaid.

## Outcome

Extend the existing anchor value with an explicit relative anchor on one bounded shape: `{shape: id, u, v, dx?, dy?}`. `u` and `v` are finite normalized coordinates of that shape's unrotated bounding box (`0..1`), and `dx`/`dy` are finite board-pixel offsets from that point. The renderer, SVG/PNG exporter, router, hit testing, local operations and daemon decoder resolve it through one shared pure geometry function. Moving or resizing the bound shape updates the endpoint; older point and ID anchors render and round-trip unchanged. The anchor is data, not a stored position to synchronize.

An endpoint may name the same shape as the other endpoint with different offsets. The router uses those resolved points without turning a lifeline into a self-loop. Refuse missing targets and targets without a finite bounded geometry; introduce a documented finite offset cap for `dx`/`dy` so one malformed value cannot create an unbounded extent. The link is by shape ID and survives hand moves; deleting the target follows the existing bound-connector deletion policy.

## Acceptance criteria

- [ ] A line from two offsets on one box stays vertical while that box moves. An arrow between offsets on two boxes stays bound when either moves or resizes. Two arrows can attach at distinct vertical offsets to the same box.
- [ ] The daemon decoder accepts only known keys, finite bounded coordinates and existing target IDs; malformed anchors refuse without changing the board. Older boards decode and export byte-equivalent geometry.
- [ ] Canvas rendering and `board.read {as:"image"}`/SVG use the same resolved endpoints. Selection, endpoint handles, route edits and hand undo/redo work with relative anchors.
- [ ] No Mermaid parser or workflow term enters `packages/boards` or daemon code. This ticket only adds a generic geometry representation that BD-62 can use.

## Comments

2026-09-26 — Filed because the current shape-ID anchor cannot express separate sequence-message ports on one participant while preserving attachment after a hand move.

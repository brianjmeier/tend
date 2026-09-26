# BD-51 — Agents read the person's ink by what it touches

ID: BD-51
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding "agents cannot use ink"
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

When Brian circles a box or underlines a word, the agent's delta reads "s-x path 160 points
120,80–420,200" (`packages/renderer/src/boards/board-delta.ts:74-81`), and the guidance says a path is
"the user's freehand; you rarely need it" (`packages/tend/src/agent-guidance.ts:147-148`). Only the SVG
read shows the mark, with no relation to nearby shapes.

## Outcome

The delta line for a path names its geometric relations to other shapes: the shapes a closed loop
encloses ("circles rank"), the text or box it runs just under ("underlines deliver"), and the shapes it
crosses. The guidance says: the person's marks; read what they circle, underline or connect.

## Acceptance criteria

- [ ] A closed loop around "rank" reads "circles rank"; a stroke just under a text reads "underlines …"; a
  stroke over two boxes reads "crosses …". Proof: `board-delta.test.ts`.
- [ ] The words are geometric only; no meaning is inferred. Proof: the same test's fixture names.
- [ ] Try-it step: a real agent asked "what did I circle?" names the shape. Proof: the transcript under
  `backlog/board/evidence/BD-51/`.

## Scope and non-goals

Geometry only: Tend interprets nothing a drawing means. No handwriting recognition.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

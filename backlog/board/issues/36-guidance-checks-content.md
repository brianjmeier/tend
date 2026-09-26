# BD-36 — The board guidance asks agents to check content, not repair layout, and flowcharts take a title

ID: BD-36
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-24](24-sources-on-first-rank.md), [BD-26](26-layered-layout.md), [BD-27](27-edge-labels-on-their-arrow.md), [BD-28](28-ports-and-separate-channels.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "the guidance asks agents to fix layout problems they cannot fix"
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Both skills say "look once at the image and fix, with one small patch … an arrow crossing a box, a
caption sitting on a stroke" (`packages/tend/src/agent-guidance.ts:126-131`; "After you draw" in
`examples/contexts/brian/contexts/workers/board-guidance.ts`). Those defects come from the helper and
router, so an agent can only work around them by taking arrows off auto routing (`route: "hand"`, which
the same skill forbids at `:198-212`) or by moving boxes, which re-routes into diagonals. The skill
also says "its title is that question", but `boardFlowchart` has no title.

Evidence: [agent-image/01-guidance-sigterm-flowchart.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/01-guidance-sigterm-flowchart.agent-image.png) against
[agent-image/02-guidance-sigterm-patch.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/02-guidance-sigterm-patch.agent-image.png).

## Outcome

"After you draw" asks the agent to check content: a wrong node, a missing edge, a label's wording.
`boardFlowchart` takes an optional `title`, drawn as bold size-m text above the block and wrapped to the
block's width. The guidance points the options fan-out and comparison recipes at the helper.

## Acceptance criteria

- [ ] The rewritten section no longer asks for layout repair in either copy, or there is one copy if
  ST-08 made Tend's guidance the only source. Proof: the guidance text test.
- [ ] A title renders above the block, no wider than the block, and wraps. Proof: helper test.
- [ ] Try-it step: a real agent asked to explain the SIGTERM contradiction draws a board whose scorecard
  passes, and the conversation holds no layout-repair patch. Proof: the transcript and the agent image,
  filed under `backlog/board/evidence/BD-36/`.

## Scope and non-goals

No new recipe helpers here; if they are wanted they are filed separately.

## Existing tickets

Shares the guidance section [WB-11](../../whiteboard/issues/11-agents-find-board-placement.md) edits (agents find `boardPlace`), so the two land together or
WB-11 first. [ST-09](../../stations/issues/09-drawing-benchmark.md)'s human half runs after this ticket.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Brian's Mermaid ruling: agents are told that any Mermaid type goes on the board and that
flowcharts become native shapes. That guidance change ships with
[BD-53](53-mermaid-diagram-shapes.md), which adds `boardMermaid`, so the guidance never names a tool
that does not exist yet. When this ticket rewrites "After you draw" and the tools list, it keeps
BD-53's lines.

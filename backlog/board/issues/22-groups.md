# BD-22 — Groups: should the board keep them?

ID: BD-22
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "missing table-stakes commands" (group)
Difficulty: M
Model: Opus 5.5
Effort: medium

## Question for Brian

Should the board store groups? Two options:

1. **A stored group.** Each shape gets an optional flat `group` id (no nesting). Clicking one member
   selects the group, ⌘G groups, and ⌘⇧G ungroups. The daemon validates the id, the SVG image and
   agents' reads show it, and agents can group too.
2. **A frame, not a group.** ⌘G draws a rectangle behind the selection (the grouping the agent
   guidance already recommends, and what BD-37 draws for a Mermaid `subgraph`). Nothing new is stored.

The recommendation is option 1, because every board Brian compares against (Figma, FigJam, tldraw,
Excalidraw, Freeform) groups this way. It is a stored field on every board, though, so it waits
for his answer.

## Problem

⌘G does nothing, and a multi-selection lasts only until the next click, so a diagram that belongs
together has to be re-selected every time it moves. The board model has no group.

Evidence: [unretained audit log](../evidence/2026-09-23-audit/README.md) (the commands survey).

## Outcome

Under option 1: members of a group move, duplicate, copy and delete together; ⌘G, ⌘⇧G and the context
menu group and ungroup; a double-click inside a group selects the member.

## Acceptance criteria

- [x] (Option 1) `group` decodes and refuses a non-string or an empty value. Proof: a `board-geometry` test
  and a `session-boards` test.
- [x] (Option 1) Clicking a member selects every member; a double-click selects only the member. Proof:
  `pen.test.ts`.
- [x] (Option 1) ⌘G and ⌘⇧G are one patch and one undo each. Proof: `history.test.ts`.
- [x] (Option 1) Agents' board reads show the grouping. Proof: `board-delta.test.ts`.
- [x] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk and iPad, grouping two boxes and an arrow and moving them as one. Proof: [BD-22 evidence](../evidence/BD-22/README.md), `--scenario groups`.

## Scope and non-goals

No nested groups; groups carry no name and no meaning.

## Existing tickets

[BD-37](37-subgraph-frames.md) maps a Mermaid `subgraph` to a frame, and to a group as well if Brian picks option 1.

## Defaults taken

Option 1, stored groups (Brian, 2026-09-30). Grouping and ungrouping are plain
`set` ops on each member's `group` field, so one patch is one undo; `group: null`
ungroups, the way a `set` back to a default removes a line end. ⌘G does nothing
for fewer than two shapes or shapes that already share one group; ⌘⇧G takes
apart every group the selection touches. A duplicated group is a fresh group of
its copies, and a lone copy of a member is in none. The selection island is the
menu that offers Group and Ungroup, since the board has no shape context menu,
and a marquee touching one member takes the whole group. The eraser still takes
only the shape it crosses.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Brian decided: **a frame, not a group** (option 2). ⌘G draws a rectangle behind the selection, and nothing new is stored.

2026-09-30 — Brian reversed the 2026-09-23 ruling: stored groups (option 1).

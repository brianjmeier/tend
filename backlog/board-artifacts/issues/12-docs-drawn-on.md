# BA-12 — Docs on boards, with diagrams and marks drawn on them

ID: BA-12
Status: ready-for-agent
Type: feature
Created: 2026-10-10
Spec: [Docs on boards, drawn on](../docs-spec.md)
Blocked by: none
Related: BA-06 (page kit, comments on page elements), BA-08 (pages as tall as their content), BA-10 (bridge, watched selectors)

## Outcome

A worker explaining a design writes a doc on its board. The doc has a reading
column, a heading scale and a title line, and in its flow a diagram of boxes and
routed arrows in the board's colours with one accent box. The person drags a box
in that diagram to a better spot and circles a row in the table below with the
pen. They fix a heading's wording in place, then send. The worker gets the moved
box, the circled row (by selector and text) and the heading edit in one batch,
and revises the doc. The circle is still on that row afterwards, and the moved
box keeps its place in the diagram.

## Rulings (Brian, 2026-10-10)

- Docs are shapes on the board, not the board itself.
- Diagrams in a doc are board shapes anchored to a region, not SVG widgets or
  Mermaid. Mermaid stays as a fallback and gains the board colours as classes.
- The agent writes the text. The person comments and fixes labels in place.
- Marks drawn over a doc stick to the element under them.

## Slices

See the spec: doc look → anchored shapes → diagram regions → label edits →
look tool. The doc look includes `5b5b97326` (page padding and wrapping, not
pushed yet).

## Rulings on the open questions (Brian, 2026-10-10)

- A doc narrower than its diagram scrolls the diagram sideways and never shrinks it.
- The 500-shape cap is too low. It becomes 2000, proven by the perf probe in slice 2.
- On a phone a diagram shrinks until its labels reach 10.5 px, then scrolls.

## Build notes

### Slice 2: the named file scope and the required union

The anchor union is a second shape discriminator. TypeScript no longer accepts
several existing builders that return a `kind` union, such as
`"rect" | "ellipse" | "diamond"`, as a single `BoardShape`. The first type gate
finds these sites outside the named files:

- `packages/boards/src/{board-layout,board-route,board-text}.test.ts`
- `packages/kit/src/board-authoring/{board-actions,flowchart-revision,mermaid-flowchart,mermaid-mindmap,mermaid-state-revision,mermaid-state}.ts`
- `packages/renderer/src/boards/pen.ts`
- `tooling/visual/src/board-canvas-heads.test.ts`

The SDK's `packages/tend/src/handle.ts` also owns `BoardPatchAnswer` and the
`Tend.board` interface. Slice 2's anchor answer and slice 5's new read need that
file, and the new read must follow the existing catalogue, handle and daemon
procedure wiring.

This conflicts with AGENTS.md's "Own only the paths named in the task prompt"
if the prompt's file list is exhaustive. Proposed resolution: permit the
supporting changes, narrow each factory's construction by its actual shape
kind, and carry the new read through the existing SDK and procedure seam.
Keep the free/anchored union; do not weaken it to an optional property bag or
cast existing builders past the gate. Scope clarification is pending. Slice 2
is stopped at this boundary; its passing decoder, bridge-pick and placement
experiments are retained locally. Independent Mermaid palette work can proceed.

### Completed work and report

Doc look is committed in `359620ab2`; the independent Mermaid palette portion
of slice 3 is committed in `6cf9cead8`. Every required gate has a clean run,
including the source-budget correction, and both production builds pass.
The remaining slices are still stopped pending the supporting-file scope
ruling. See [the build report](../evidence/ba12-build-report.md) for the exact
results, failed attempts, rendering-route proposal and remaining checks.

### Slice 3: the phone floor and the board camera

Decision 13 requires the smallest region label to remain at least 10.5 px on
screen. The existing camera ADR (`2026-10-09-board-camera-is-a-css-transform`)
also permits zooming the whole drawing below 100%. A native 12 px board label
is already below the floor at camera scale 0.5; region shrinkage alone cannot
satisfy both descriptions.

The proposed resolution is to let the phone region scale above 1 when needed
for the on-screen floor, then scroll. The alternative is to apply the floor
only to region shrinkage and let the person's board zoom reduce it further.
A clarification was requested during the resumed build. After checking the
camera and the binding on-screen outcome, this was treated as a decision beyond
the spec: phone scaling may exceed 1 to preserve the stated floor. The question
remains available for the lead to override. Headed mobile WebKit verifies
10.5 px labels at both 100% and 50% board zoom.

Ruled 2026-10-10, with the Tendy session's agreement: the floor limits only
the region's own shrink-to-fit on a phone. The person's board zoom scales a
region like everything else, and a region never grows above 1 to fight it.
Readable text comes from opening the board or region at full size, as in
TENDY-13, not from a floor that resists zoom.

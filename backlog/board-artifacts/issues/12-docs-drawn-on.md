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

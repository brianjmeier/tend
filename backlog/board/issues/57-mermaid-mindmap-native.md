# BD-57 — `mindmap` converts to native shapes: nodes are boxes and branches are lines

ID: BD-57
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-53](53-mermaid-diagram-shapes.md), [BD-54](54-mermaid-er-native.md) (the generalised read-back)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: the board supports all of Mermaid (hybrid)", native conversion for the box-and-line types
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

After [BD-53](53-mermaid-diagram-shapes.md), a mindmap is one opaque drawing. A mindmap is the diagram
people most want to grow by hand: drag a node, add a branch, recolour a subtree. That needs native
shapes.

## Outcome

`tend/kit` gains `mermaid-mindmap.ts`, which `boardMermaid` calls for a `mindmap` source. It reuses the
reader's patterns and placement, as [BD-54](54-mermaid-er-native.md) lists them, and BD-54's generalised
read-back and revision. The layout is the layered layout ([BD-24](24-sources-on-first-rank.md)–[BD-26](26-layered-layout.md)),
run left to right from the root as a tree. Mermaid's own radial layout is not reproduced.

### What maps to native shapes

| Mermaid | Native |
| --- | --- |
| The root and every node, nested by indentation | One shape per node |
| `id[text]` (square) and `id(text)` (rounded square) | A `rect` |
| `id((text))` (circle) | An `ellipse` |
| A node in the default shape (bare text) | A `text` shape, which Mermaid also draws as bare text |
| Parent to child | A `line` (no head), bound from parent to child |
| `%%` comments | Ignored, and reported in `unsaid` |

### What refuses until a native mapping exists

- The shapes the board has no match for: `))bang((`, `)cloud(` and `{{hexagon}}`.
- Icons (`::icon(…)`) and classes (`:::`).
- Markdown strings.
- Configuration: front-matter config and `%%{init}%%`, including `layout`.

A new source that uses any of these refuses before `board.patch`, naming the construct. Previously
stored BD-53 blocks remain readable and editable as source until explicit conversion under
[BD-61](61-convert-existing-mermaid-shapes.md).

## Acceptance criteria

- [ ] Every `mermaid-example` on the docs page at the pinned version's tag either converts or refuses
  before writing with its unsupported construct named. Mermaid's "Unclear indentation" rule
  holds: a node attaches to the nearest shallower node above it. Proof: a table-driven case in
  `mermaid-mindmap.test.ts`.
- [ ] A `line` binds to a `text` shape and follows it when the text shape moves. Proof: an
  `apply-ops.test.ts` case.
- [ ] **Round trip, as in WB-06.**
  - A converted mindmap reads back as canonical source, indented two spaces per level, with each node's
    children in their order on the board (top to bottom). It re-parses to the same shapes.
  - An unchanged source is an empty patch with `unchanged: true`.
  - A child moved by hand keeps its place through a revision that adds a sibling.
  - A line rewired to a foreign shape refuses and names it.

  Proof: `mermaid-mindmap.test.ts`.
- [ ] A new scorecard fixture (a root, four branches and twelve leaves) scores `through` 0. Proof:
  [BD-23](23-drawing-scorecard.md)'s scorecard.
- [ ] **Visual proof.** For the fixture: the agent's image, and desktop and iPad screenshots after Fit,
  each beside a previously stored BD-53 legacy fixture, not a new opaque insertion. The files go under
  `backlog/board/evidence/BD-57/`.

## Scope and non-goals

No radial or two-sided layout, and no collapse. Nothing is converted halfway.

## Existing tickets

[BD-33](33-wrap-long-flows.md)'s wrapping applies to a wide mindmap as it does to a long flow.

## Needs Brian

None.

## Progress, 2026-09-27

Native mindmap action routing, public exports, read/revise behavior and agent
guidance landed in `abe2fe9a5`; the stored BD-53 comparison and capture harness
were corrected in `ba3b50877`. The action and converter focused tests pass,
including the 0-through scorecard. The evidence uses the exact legacy
`patchflow` shape from `BD-53/agent-image-board.json`, beside the new editable
mindmap. [The evidence README](../evidence/BD-57/README.md) identifies the
source and screenshots. The iPad-sized touch capture is a browser emulation;
the physical iPad visual proof remains open, so this ticket is not closed.

## Defaults taken

- **Layout.** A one-sided tree, left to right, through the layered layout. A two-sided layout (branches
  split left and right of the root) is a later ticket if Brian wants it.
- **Keys.** A node is keyed on its explicit id, or on its path of labels from the root when it has none.
  So relabelling a node that has no id is a removal and an addition, which the guidance says in one line.
  One key function.

## Comments

2026-09-23 — Filed from Brian's ruling. Syntax from the Mermaid 12.0.0 docs page `mindmap.md` at the tag.

2026-09-26 — BD-60 supersedes the diagram-shape fallback for new writes. Unsupported syntax now refuses;
legacy BD-53 blocks remain available for explicit BD-61 conversion.

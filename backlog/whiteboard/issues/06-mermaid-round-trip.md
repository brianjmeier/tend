# WB-06 — Editing a drawing through Mermaid, not only creating one with it

ID: WB-06
Status: in-review
Status was: built — evidence below
Created: 2026-09-15
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

Mermaid source creates a drawing and is then gone. An agent that wants to change
a diagram it authored has to work shape by shape with `board.patch`, because
nothing carries the source forward. Brian raised this while reviewing #210 and
asked for it as its own ticket rather than part of the prompt work.

## Outcome

The drawing is the only truth, and Mermaid is a lens on it. Option 1, made
safe by turning the round trip into a difference rather than a replacement:
nothing is stored beside the board, the source is read from the shapes each
time, and a revision patches only what the source changed.

`examples/board-authoring/flowchart-revision.ts` (copied to
`examples/contexts/brian/lib/board-authoring/`) adds two pure helpers, and
`lib/board-actions.ts` publishes them to Workers and PRs beside
`boardFlowchart` and `boardPlace`:

- `flowchartSource(board, namespace)` — the shapes under a namespace spelled
  back as source: nodes first, then edges, one header per diagram, the
  direction read from the way most arrows run. Beside it, `unsaid`: the facts
  the source has no words for (a node's colour or link, an arrow's colour or
  hand route). The lens does not guess: a label the subset cannot spell, a
  shape under the namespace the helper did not draw, an arrow that does not
  join two nodes of its diagram, or an empty namespace refuses and names the
  shape, pointing at `board.patch`.
- `reviseFlowchart(source, { destination, board, namespace })` — the smallest
  patch that makes the drawing say what the source says, keyed on node ID and
  directed pair. What stays keeps its position, size, colour, link and route;
  a changed label or kind is a `replace` in place; what the source drops is
  removed, arrows before nodes; a new node lands where a fresh layout would
  put it, shifted by the median offset of the nodes that stayed; a diagram the
  source gains lands below everything under the namespace, one it loses is
  removed whole. An unchanged source is an empty patch with `unchanged: true`.

## The open questions, answered

**What survives reconstruction?** Everything, because reconstruction is never
followed by re-insertion. Hand-moved positions, hand-bent arrows, colours and
links have no Mermaid spelling and never need one: the revision keys on
identity and touches only the fields the source owns (label, kind, the set of
nodes and edges). The reader lists them as `unsaid` so the agent knows they
are there and will stay.

**Does reconstruction refuse a namespace the user edited by hand?** Only when
the hand edit left something the lens cannot honestly spell — a label with
parentheses, a text shape given a namespace ID, an arrow rewired to a foreign
shape. Then it refuses, names the shape, and says to use `board.patch`. Moving,
colouring, linking and bending are not refusals; they are `unsaid`.

**Which copy is truth?** There is one copy. The source is derived on read and
discarded on write.

**Replace or add beside?** Neither: diff. A re-emitted source with the same
node IDs is an edit of the same shapes; a renamed node ID is a removal and an
addition, which the skill says in one line.

**Where does the source live and who reads it back?** Nowhere; the agent
asks `boardFlowchartSource` when it wants to edit through source, and may
equally use `board.patch`. The catalogue in both skills names the pair beside
the rest without ranking them (D046).

**Is an edit expressed as source at all?** Sometimes. `board.patch` remains
right for a colour, a link, a position, one label. Source is right when the
change is structural — nodes and edges in, out, or relabelled across a
diagram — and the agent chooses.

## Acceptance evidence

- `examples/board-authoring/flowchart-revision.test.ts` — read-back, the empty
  patch, hand edits surviving a relabel, placement of new nodes and new
  diagrams, self-cycles bending around a moved node, direction read from a
  drawing dragged sideways, and every refusal; all against the daemon's pure
  patcher.
- `examples/contexts/brian/lib/board-actions.test.ts` — the two actions over a
  fixture session board.
- `examples/contexts/brian/lib/board-authoring/copies.test.ts` keeps the copy
  byte-identical.
- `apps/daemon/src/agents/source.test.ts` — the bundled skill names both and no
  longer calls `board.patch` the only way to change a drawing.

## Left open

Direction is inferred, not stored, so a diagram someone spread sideways reads
back as `LR`; that is the honest reading of the drawing. Collision-aware
placement of new nodes is the same open item it is for insertion. A namespace
held by several diagrams re-indexes nothing: the source's diagram order is the
index order, so reordering diagrams in the source moves their contents between
indices and reads as removals and additions.

## Comments

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: XS · Haiku 4.5 · low effort — Verified via git log (bb321d70, #226) and the cited test files (flowchart-revision.test.ts, board-actions.test.ts, copies.test.ts, agents/source.test.ts) all exist. Pure closing/index-fix task.

Out of date:

- README.md's WB-06 row still says needs-triage; the file itself says built and cites commit bb321d70 (#226, merged) plus four test files as evidence.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **No code branch.**
- **Moved:** #14, reordering diagrams in a multi-diagram source → [WB-12](12-reordered-diagrams-keep-their-shapes.md)
  (`needs-triage`). Brian accepts the limitation or asks for the fix.
- **Note:** "Left open" still calls collision-aware placement open (#13). It has landed:
  `vacantExtent` in `flowchart-revision.ts`, tested at `flowchart-revision.test.ts:156` and
  `mermaid-flowchart.test.ts:217`. Read that sentence as history.
- The README row read `needs-triage` although this file reads built. It is corrected to built in
  this pass.
- **Closable now,** with WB-12 carrying the one open item. **Needs Brian:** only WB-12's call.

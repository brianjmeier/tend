# Board authoring

Board authoring is Tend's, and it ships in `tend/kit` (ST-08; Brian,
2026-09-23: the kit, not the SDK). A station's own code imports it as well as
its view — the daemon serves the kit's board-authoring half to a station's
controller — so nothing is copied beside a station any more. The source is
`packages/kit/src/board-authoring/`.

## The actions

`boardActions` holds four ordinary station actions over `tend.board`. Spread
them into a station's `actions` and its agents see them in their catalogue as
`actions.<station>.boardPlace` and so on. A station that does not spread them
offers none: Tend mounts nothing on its own, and its board guidance (one
skill for every station) tells an agent to look in `tend tools` before it
reaches for them, and to place with `board.patch` when they are absent.

```ts
import { defineStation } from 'tend'
import { boardActions } from 'tend/kit'

export default defineStation({ /* id, title, machine… */ actions: { ...boardActions } })
```

- `boardPlace` — one box below or right of an existing box, with a gap.
- `boardFlowchart` — flowchart source drawn as native boxes and arrows, at an
  origin or against an anchor.
- `boardFlowchartSource` / `boardFlowchartRevise` — a flowchart read back as
  source, and the whole source as it should now read patched as the difference.

Each draws where `readDestination` allows: an agent on its own conversation's
board, the person on a session of the station that they name. They draw on a
board that exists (`board` is its id); a new board is started with
`board.patch` and `create: true`. They add no SDK verb and Tend interprets
nothing they draw: the result is ordinary shapes.

## The helpers

The pure helpers under the actions are exported too, for a station that wants
its own action shape. None of them calls the daemon, reads files, runs
Mermaid, or changes a board.

## Relative placement

`relativePlacement(fullBoard, input)` supports `below` and `rightOf` an existing
rectangle, ellipse or diamond. The anchor must have finite coordinates and
positive width/height. Text, lines, arrows and paths are refused because their
visual bounds require measurement or routing; the helper does not guess them.
The new shape's size must also be positive. Gap is an explicit, finite,
nonnegative number; alignment is required:

| Alignment | `below` | `rightOf` |
| --- | --- | --- |
| `start` | left edges | top edges |
| `center` | horizontal centers | vertical centers |
| `end` | right edges | bottom edges |

For a plan at `(100, 50)` sized `200 × 100`, placing a `120 × 80` implementation
box below with gap `30` and center alignment yields `(140, 180)`. A verification
box to the right with gap `40` and start alignment begins at `(340, 50)`.

```ts
import { relativePlacement } from 'tend/kit'

const answer = await tend.board.read({ context: ctx.id, board: 'design' })
if (!('boards' in answer)) throw new Error('Expected geometry')
const board = answer.boards.design
if (!board) throw new Error('The design board is missing')
const { basedOnRevision, ...geometry } = relativePlacement(board, {
  anchor: 'plan', relation: 'below', gap: 30, alignment: 'center',
  size: { w: 160, h: 80 },
})
await tend.board.patch({ context: ctx.id, board: 'design', ops: [
  { op: 'add', shape: { id: 'implementation', kind: 'rect', ...geometry, text: 'Implement' } },
] })
```

The caller selects the new ID and handles collisions through ordinary patch
refusal. Placement does not retain a relationship: moving the anchor later does
not move the new shape. The regular board patch may fit a box to its text, so
choose dimensions that accommodate the label and read the resulting geometry
when placing the next shape.

## Flowcharts

`mermaidFlowchart(source, input)` accepts this deliberately small subset:

```mermaid
flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A
```

- Header: exactly `flowchart TD` or `flowchart LR`. A source may hold several
  diagrams: every further header starts a new one, and the statements under it
  belong to that diagram. There are no fences, and a statement before the first
  header refuses.
- Statements: one node declaration or one directed `-->` edge per line or
  semicolon. Blank lines are allowed. Edge chains must be separate statements.
- IDs: a letter followed by up to 23 letters, digits or underscores.
- Nodes: `A[Rectangle]`, `B{Diamond}` or `C(Ellipse)`. Plain quoted labels,
  such as `A["Receive request"]`, also work. Every endpoint needs a labeled
  declaration, inline or elsewhere. Repeating an identical declaration is fine;
  conflicting declarations refuse.
- Edges: `A --> B` or `A -->|label| B`. Branches, cycles and self-cycles work.
  Duplicate directed pairs refuse because their labels would overlap.
- Labels: 1–120 characters, not all whitespace. No control characters, markup,
  escapes, or syntax delimiters: brackets, braces, parentheses, angle brackets,
  pipe, semicolon, backslash or embedded double quotes.
- Bounds: 32,768 source characters, 80 nodes, 120 edges, and at most 500 shapes
  after insertion, counted as totals across every diagram in the source. An
  insertion is additions only, so its patch holds at most 80 + 120 = 200 `add`
  operations. A source past any bound refuses before `mermaidFlowchart` returns
  a patch, and one insertion is never split across calls. The daemon still
  validates its final board size and all ordinary limits.

All other syntax refuses before a patch is returned: scripts/HTML, `click`,
`style`, classes, directives, comments, subgraphs, alternate arrow forms,
additional diagram families and advanced Mermaid formatting. Nothing executes
authored diagram content.

```ts
import { mermaidFlowchart } from 'tend/kit'

const plan = mermaidFlowchart(source, {
  destination: { context: ctx.id, board: 'design' }, // or { session, board }
  board: fullBoardRead,
  namespace: 'request42',
  origin: { x: 600, y: 100 },
})
await tend.board.patch(plan.patch)
```

The destination is explicit and requires exactly one context or session owner.
Pass the full current destination board read. For a deliberately new board,
pass `{ revision: 0, shapes: [] }` and send the patch with `create: true`; the
helper does not discover board existence.

Several diagrams in one source are laid out independently and placed as
separate blocks: the first at `origin`, and each next one after the block
before it — below a `TD` block, to the right of an `LR` block — with a
120-pixel gap. The result is still one additions-only patch that refuses
entirely if any diagram in the source is invalid. `plan.extent` is the box the
whole insertion occupies, which a caller can use to place it relative to
existing content (see `relativePlacement`).

The caller supplies a namespace for this insertion. IDs are deterministic and
always carry the diagram's index, counting from zero: `request42:0:node:A` and
`request42:0:edge:0`, where edges follow source order. A second diagram in the
same source is `request42:1:node:A`, so the same node ID may appear in each
diagram, and reusing a namespace collides whatever either insertion's diagram
count is. Any
collision with the supplied board refuses the entire plan; no existing shape is
replaced and no silent numeric suffix is chosen. Reuse a namespace to reproduce
a plan against the same read, or choose a fresh namespace for a second insertion.
This is not a Mermaid-to-board resynchronization tool.

Layout uses breadth-first ranks and separate sibling lanes. Disconnected
components follow earlier ones; cycles terminate without unrolling. Boxes share
one cell: 160 × 90 at least, grown by the board's own text fit (`fitBoxToText`
from `packages/boards`) until every label fits, so a long label wraps rather
than widening the diagram and the daemon's re-fit leaves each box as drawn.
Spacing is 70 pixels. This is a useful
initial layout, not crossing-minimizing graph layout or guaranteed text
measurement. The caller chooses an origin clear of existing content. Ordinary
arrows bind to node IDs and use the board's automatic routing. Self-cycles use
editable hand-route bends; those bends need adjustment after moving the node.
As with any board patch, native text fitting and arrow routing may refine the
drawing, including existing automatically routed arrows.

The result contains only `add` operations for native shapes. Each node's label
and geometry and each arrow's label can subsequently be edited with regular
`set` operations, without retaining or reparsing the source text. Existing
notes, links, selections and other content are not targeted by the helper.

## Changing a drawing through its source

`flowchartSource` and `reviseFlowchart` are the lens: nothing is stored beside
the board, and the drawing stays the only truth.

`flowchartSource(fullBoard, namespace)` spells the shapes inserted under a
namespace back as source — nodes first, then edges, one header per diagram,
`TD` or `LR` read from the way most arrows run (or, with no arrows, from the
way the boxes spread) — and returns beside it `unsaid`, the facts the source has
no words for: a node's colour or link, an arrow's colour or hand route. It does
not guess: a label the subset cannot spell, a shape under the namespace the
helper did not draw, an arrow that does not join two nodes of its diagram, or
an empty namespace refuses and names the shape.

`reviseFlowchart(source, { destination, board, namespace })` takes the whole
source as it should now read and returns the smallest patch that makes the
drawing say the same, keyed on node ID and directed pair. A node that stays
keeps its position, size, colour and link, replaced in place only when its label
or kind changed; an arrow that stays keeps its route and bends, replaced only
when its label changed; what the source drops is removed, arrows before nodes.
A new node lands where a fresh layout would put it, shifted by the median offset
of the nodes that stayed; with none staying, the block keeps its top-left. A
diagram the source gains lands below everything under the namespace; one it
loses is removed whole. The result carries `summary` counts and an empty `ops`
list when nothing differs.

Source blocks pair with the drawing's diagram indices in sorted order, so a
source that leaves the same gaps as the drawing is unchanged. The *n*-th block
matches the *n*-th existing index; a block the source gains takes an index
strictly above the largest drawn; trailing blocks the source drops remove the
original indices they paired with. Source order — not the numeric index —
decides correspondence, so a drawing holding only diagram `1` is revised by a
one-block source, and one holding `0` and `2` by a two-block source. Geometry,
colours and links survive because a paired index never moves. Collision
avoidance reserves the same paired indices: a block that stays put keeps its
space, and a diagram the source drops frees its own.

```ts
import { flowchartSource, reviseFlowchart } from 'tend/kit'

const { source, unsaid } = flowchartSource(board, 'request42')
const revised = reviseFlowchart(source.replace('Publish', 'Ship it'), {
  destination: { context: ctx.id, board: 'design' }, board, namespace: 'request42',
})
if (revised.patch.ops.length > 0) await tend.board.patch(revised.patch)
```

## Collision-aware placement

Insertion moves each new diagram as a block past occupied boxes. Revision keeps
all surviving geometry fixed and moves only new nodes past surviving boxes,
other diagrams, unrelated boxes, and nodes added earlier in the same plan.
Placement is deterministic, follows the diagram direction, and leaves a 70-unit
gap when resolving a collision; a clear requested position stays unchanged. Boxes removed by the revision do not reserve space.

This avoids the rectangles, ellipses and diamonds in the supplied read; free
text, file cards and ink are not avoided yet. Arrow crossings and label
collisions still require visual review. Existing overlaps are preserved. The
shape and operation limits are the boards package's own (`BOARD_MAX_SHAPES`,
`BOARD_MAX_OPS_PER_PATCH`), and a drawing's extent is measured with its
`boardShapeBounds`.

## Revision and verification limits

`reviseFlowchart` applies the daemon's per-call limit as its own atomic revision
budget. It counts removals, replacements, and additions together and refuses
more than 200 before returning, naming the operation count and asking for a
smaller structural revision. A revision is one `board.patch`; the helper never
splits the write across calls, raises the daemon's limit, or truncates
operations, and the calling action sends no patch when the helper refuses.
`mermaidFlowchart` is additions only, under 80 nodes and 120 edges counted
across the whole source, so one fresh insertion carries at most 200 `add`
operations; a source past any bound refuses before the helper returns a patch.

Every helper refuses an `unchanged` board read without shapes. `basedOnRevision`
is provenance for the supplied geometry, **not a compare-and-swap fence**.
`BoardPatchInput` has no expected-revision field. Another hand can move an anchor
or add content between read and patch; a fresh read narrows that window but does
not make it atomic. The caller should show/recompute stale plans as appropriate.
Do not claim a conditional commit or automatic collision avoidance against
concurrent edits.

Run the focused tests from the repository root:

```sh
bun test packages/kit/src/board-authoring
```

Tests exercise pure helpers, the existing native-shape decoder, and the existing
pure board patcher for insertion and independent edits. They do not start a
daemon, native app, browser, or provider. Runtime action wiring, human visual QA,
mobile parity and full ticket completion remain separate integration evidence.

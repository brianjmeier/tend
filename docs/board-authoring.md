# Board authoring

Board authoring is Tend's, and it ships in `tend/kit` (ST-08; Brian,
2026-09-23: the kit, not the SDK). A station's own code imports it as well as
its view — the daemon serves the kit's board-authoring half to a station's
controller — so nothing is copied beside a station any more. The source is
`packages/kit/src/board-authoring/`.

## The actions

`boardActions` holds nine ordinary station actions over `tend.board`. Spread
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

- `boardPlace` — one box below or right of an existing box, with a gap, clear
  of every shape already drawn. Its answer carries `side`: the side of the
  anchor the box landed on (see [Relative placement](#relative-placement)).
- `boardFlowchart` — supported flowchart source drawn as native boxes and arrows,
  at an origin or against an anchor. Against an anchor its answer carries
  `side` too; ordinary `%%` comments are listed in `unsaid`. Styling and
  alternate strokes refuse before a write.
- `boardMermaid` — supported flowcharts, graphs, ER diagrams, class diagrams and state diagrams
  become editable native shapes. ER entities are boxes; cardinality relationships
  are bound lines, dashed when non-identifying. Classes are boxes whose member
  lines stay visible; their bound arrows retain both relation ends and dash.
  Class node IDs include the declared direction, so source read-back keeps
  TB, BT, LR and RL even for cycles or disconnected classes.
  State diagrams become boxes and bound transition arrows, with start and end
  ellipses, choice diamonds, and fork and join bars. State IDs also keep the
  declared direction, so cyclic drawings read back correctly. Composite states,
  notes, styling and configuration remain unsupported native constructs.
  Class cardinalities use the documented one-token spellings. A lone one-sided
  cardinality without a label, or a label ambiguous with an unquoted
  cardinality at either end, refuses before writing. HTML and Markdown formatting
  in class labels, members or relation labels also refuses before writing.
  Mixed types and other
  unsupported constructs also refuse; no new opaque Mermaid shape is inserted.
- `boardMermaidSource` / `boardMermaidRevise` — read a native Mermaid namespace
  as canonical source and patch only semantic differences. They infer the type
  from native shape IDs; hand moves, colours, links and routes survive edits.
- `boardFlowchartSource` / `boardFlowchartRevise` — a flowchart read back as
  source, and the whole source as it should now read patched as the difference;
  these names remain aliases for existing callers.
- `boardTable` — any comparison drawn as native shapes on one grid, at an
  origin or against an anchor (see [Tables](#tables)).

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
rectangle, ellipse or diamond, and answers `{ x, y, w, h, basedOnRevision }` —
the rectangle and the revision it was read at, nothing else, so it spreads into
an `add` shape as below. `placeBeside(fullBoard, input)` is the same placement
with `side` added: `rightOf`, `below`, `leftOf` or `above`, the side of the
anchor the rectangle landed on. The anchor must have finite coordinates and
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

That place is taken when it keeps `gap` from every shape on the board — boxes,
free text, file cards, ink (with half its stroke) and every arrow or line by the
route the canvas paints. When it does not, each side of the anchor in turn (the
one asked for, then right, below, left and above) is walked past whatever is in
its way: out from the anchor, or along the anchor's side either way, but never
so far along that the rectangle no longer shares any of the anchor's height (on
the left or right) or width (above or below) — past that it would read as
beside some other shape. The clear rectangle nearest the place asked for wins;
on a tie, the one that leaves the whole drawing's longer side shorter, then the
earlier walk. A walk stops on whole board units, so ink's half stroke does not
leave fractions in the shapes placed after it. The answer is deterministic, and
`side` is where the rectangle is, so it can be told as it is.

```ts
import { relativePlacement } from 'tend/kit'

const answer = await tend.board.read({ station: ctx.id, board: 'design' })
if (!('boards' in answer)) throw new Error('Expected geometry')
const board = answer.boards.design
if (!board) throw new Error('The design board is missing')
const { basedOnRevision, ...geometry } = relativePlacement(board, {
  anchor: 'plan', relation: 'below', gap: 30, alignment: 'center',
  size: { w: 160, h: 80 },
})
await tend.board.patch({ station: ctx.id, board: 'design', ops: [
  { op: 'add', shape: { id: 'implementation', kind: 'rect', ...geometry, text: 'Implement' } },
] })
```

The caller selects the new ID and handles collisions through ordinary patch
refusal. Placement does not retain a relationship: moving the anchor later does
not move the new shape, unless the shape keeps its place (below). The regular board patch may fit a box to its text, so
choose dimensions that accommodate the label and read the resulting geometry
when placing the next shape.

## Keeping a shape below a page

A page's height is only known once the person's app has drawn it, and boxes
grow to fit their text, so a shape placed by absolute `y` under another is
covered when that one grows. A box, page, file card or diagram may instead
carry `place: { below: '<id>', gap }` or `place: { right: '<id>', gap }` (gap
0–400, default 40), naming another such shape:

```ts
{ op: 'add', shape: { id: 'legend', kind: 'rect', x: 0, y: 0, w: 160, h: 60,
  text: 'Legend', place: { below: 'decide', gap: 40 } } }
```

Tend sets the placed shape's `y` (below: the reference's `y + h + gap`) or `x`
(right: `x + w + gap`) and keeps the other axis as given. Whenever the
reference's stored position or size changes — a patch, the person's drag, or a
page's measured height — every shape placed against it moves, and those placed
against them, each once, in order. Arrows and anchored shapes follow as they do
for any move. Shapes without `place` never move.

`board.patch` refuses a `place` naming the shape itself, a shape the board does
not hold, one that is not a box, page, card or diagram, a shape anchored to a
page, or a cycle. `set { place: null }` removes it; removing the reference
removes it too. When the person drags a placed shape, it drops its `place` and
stays where they put it. `boardPlace` with `keep: true` stores the side and gap
it landed at; without it, placement is one-time as before. `board.read` answers
`place` with each shape that carries it.

## Flowcharts

`mermaidFlowchart(source, input)` reads the flowchart Mermaid agents write
(the reader is `mermaid-reader.ts`):

```mermaid
flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A
```

- Header: `flowchart` or `graph`, with `TD`, `TB` (the same as `TD`), `BT`,
  `LR` or `RL`, alone on its line; with no direction it is `TD`. `BT` and `RL`
  run the ranks backwards. A source may hold several diagrams: every further
  header starts a new one, and the statements under it belong to that diagram.
  There are no fences, and a statement before the first header refuses.
- Statements: one per line or semicolon (outside quotes); blank lines are
  allowed. A statement may chain links, `A --> B --> C`, and join nodes with
  `&`, `A & B --> C & D` (an edge from each to each).
- IDs: letters, digits and underscores, with single hyphens between them, such
  as `step-1`. The shape ID a node makes, `<namespace>:<index>:node:<id>`, must
  fit the board's 64 characters, so a node ID runs to 64 less that prefix: 55
  characters under a one-letter namespace, 52 under `risk`. A longer one
  refuses and says to shorten the namespace or the ID.
- Nodes: `A[box]`, `A(round)`, `A([stadium])`, `A((circle))`,
  `A(((double circle)))`, `A[(cylinder)]`, `A[[subroutine]]`, `A{decision}` and
  `A{{hexagon}}`, drawn as rectangles (box, cylinder, subroutine), ellipses
  (round, stadium, circles) and diamonds (decision, hexagon). A node named by
  its bare ID, declared nowhere, is a rectangle labelled with its ID, and every
  node keeps the place in the source where it is first named. Repeating an
  identical declaration is fine; conflicting declarations refuse. A class such
  as `A:::name` refuses because native Board shapes cannot preserve it.
- Links: `-->` and `-->|text|` or `-- text -->` draw an arrow; `---`,
  `---|text|` and `-- text ---` a line. Dotted (`-.->`, `-. text .->`) and thick
  (`==>`, `== text ==>`) links refuse rather than becoming plain arrows or
  lines. Longer links (`--->`) are the same link. Branches, cycles and
  self-cycles work; a line from a node to itself refuses. Duplicate edges
  refuse because their labels would overlap.
- Labels: 1–120 characters, not all whitespace, without control characters.
  A quoted label, `A["a [b] {c} | d"]`, holds any character but a quote; an
  unquoted one plain text with balanced parentheses. Link text follows the same
  rule, so `A -- "a --> b" --> C` is one link labelled `a --> b`.
- Read past, and listed in `unsaid`: ordinary `%%` comments. Mermaid directives
  (`%%{…}%%`), `style`, `classDef`, `class`, `click`, `linkStyle`, `accTitle`
  and `accDescr` lines refuse before a patch. A node that happens to be called
  `class` or `style` is still a node when a link follows it.
- Bounds: 32,768 source characters, 80 nodes, 120 edges, and at most 500 shapes
  after insertion, counted as totals across every diagram in the source. An
  insertion is additions only, so its patch holds at most 80 + 120 = 200 `add`
  operations. A source past any bound refuses before `mermaidFlowchart` returns
  a patch, and one insertion is never split across calls. The daemon still
  validates its final board size and all ordinary limits.

Everything else refuses before a patch is returned, and each refusal names the
construct and the spelling that is accepted: `subgraph … end` (BD-37),
`direction` inside a diagram, bidirectional, circle- and cross-ended links
(`<-->`, `--o`, `--x`), the invisible link `~~~`, the shapes the board cannot
draw (`A>flag]`, `A[/lean/]`, `A@{ … }`), other diagram families, and an
unquoted label holding syntax. Nothing executes authored diagram content.

```ts
import { mermaidFlowchart } from 'tend/kit'

const plan = mermaidFlowchart(source, {
  destination: { station: ctx.id, board: 'design' }, // or { session, board }
  board: fullBoardRead,
  namespace: 'request42',
  origin: { x: 600, y: 100 },
})
await tend.board.patch(plan.patch)
```

The destination is explicit and requires exactly one station or session owner.
Pass the full current destination board read. For a deliberately new board,
pass `{ revision: 0, shapes: [] }` and send the patch with `create: true`; the
helper does not discover board existence.

Several diagrams in one source are laid out independently and placed as
separate blocks: the first at `origin`, and each next one after the block
before it — below a `TD` or `BT` block, to the right of an `LR` or `RL` block —
with a 120-pixel gap. The result is still one additions-only patch that refuses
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

Layout is layered (`packages/kit/src/board-authoring/layered-layout.ts`).
A depth-first search in source order marks the edges that close a cycle; every
source starts on the first rank, and every other node sits one rank past the
furthest node it is reached from, so a join sits below all its parents. An edge
that skips ranks passes a slot in each rank it crosses. Up to eight barycenter
sweeps order each rank to reduce crossings, and four passes centre each node
over the nodes it joins, ending with parents centred over their children; an
edge passing by never pulls a node off its child. LR, BT and RL are the same
layout transposed or reversed, and the same source always gives the same
geometry. Disconnected components are laid out side by side as their own
blocks. Each box is sized to its own label on one line, up to the board's
320-pixel text wrap width, with extra room inside a diamond or an ellipse; it
is at least 96 × 44, then grown by the board's own text fit (`fitBoxToText`
from `packages/boards`), so the daemon's re-fit leaves each box as drawn. The
boxes of one rank share one height. Ranks are 56 pixels apart, neighbours in a
rank 48, and components 96. Labels reserve no space in the layout, and text
measurement is the board's character estimate, not real glyph widths.
A block whose origin is taken moves forward, the way the diagram
runs, until it keeps the gap from everything on the board (see
[Collision-aware placement](#collision-aware-placement)). Ordinary
arrows bind to node IDs and use the board's automatic routing. Self-cycles use
editable hand-route bends; those bends need adjustment after moving the node.
As with any board patch, native text fitting and arrow routing may refine the
drawing, including existing automatically routed arrows.

The result contains only `add` operations for native shapes. Each node's label
and geometry and each arrow's label can subsequently be edited with regular
`set` operations, without retaining or reparsing the source text. Existing
notes, links, selections and other content are not targeted by the helper.

## Tables

`boardTable(input)` lays a table out on one aligned grid and answers
`{ basedOnRevision, patch, extent, origin }` the way `mermaidFlowchart` does.
`input` carries the `destination`, the full `board` read, a `namespace` (the
table's id), an `origin`, the `header` (one label per column), the `rows`
(exactly one cell per column each) and `widths`: `"fit"`, or one width per
column. A cell is `{ text, color }`, where `color` is one of the board's colour
names or `null` for ink. The action takes `color` as optional and passes its
absence as `null`. What a colour means is the station's to say, in its brief.

- Every cell is a square-cornered `rect` (`corners: "square"`) outlined in
  the board's ink, standing edge to edge with its neighbours, so the cells
  read as one grid. The header is a band of such cells over the rows; a blank
  label or cell is an empty square.
- A coloured cell is the same one square with `fill: "wash"`: its colour
  washes the cell behind its words and colours the words, while its outline
  stays in ink with the rest of the grid. A plain cell has no wash.
- The whole table is one group, `<namespace>:table`, so it moves, duplicates
  and deletes as one. A board already holding that group refuses.
- A fitted column is as wide as its widest line, between 64 and 240 units;
  past 240 its words wrap. A given width is kept. Either way a column is never
  narrower than its longest word, so no word is split.
- Each row is as tall as its tallest cell, fitted with the boards package's
  `fitBoxToText`, so the daemon's own fit leaves every cell as drawn.
- Ids are `<namespace>:head:<column>` and `<namespace>:cell:<row>:<column>`;
  the same input draws the same table. A taken id refuses.
- A table whose origin is taken moves down until it keeps the gap from
  everything on the board, and `origin` says where it landed.
- A ragged row, a width per column that does not match, an oversized cell, or a
  table past `BOARD_MAX_OPS_PER_PATCH` or `BOARD_MAX_SHAPES` refuses with the
  count; no row is ever cut.

## Pages

A page is an `html` shape. Tend draws it as tall as its content at the width it
was given, so a page is planned by its width alone. The person's app stores the
height it draws back as the page's `h` (a person-only `measure` with
`part: "height"`), whenever it differs, so every placer reading the board sees
the page as tall as it is drawn. When that stored height makes the page cover
shapes it did not cover before, Tend mails the conversation holding the board
once, naming the page, both heights and each covered shape; it moves nothing.
`board.patch` answers `overlaps: [{id, covers: [{id, w, h}]}]` for the shapes
it added or changed that cover others by their stored sizes.

- One board holds one piece of work: an index page first, then one page per
  item.
- Pages stand side by side, never one under another; nothing goes below a page.
- The index page links to each page.
- At a cap, do what the refusal says. Every refusal names the cap, what the
  holder has, and the pattern that fits.
- To check a board's layout, read it with `board.read` and `as: "image"`. A
  page no open app captured is drawn as its text at its stored `w` and `h`,
  cut with an ellipsis where its text runs past, and its anchored shapes stand
  at their stored placement. The answer then says: pages drawn as text
  stand-ins at their stored size: their content isn't the app's rendering;
  their boxes and the shapes around them are.

The caps live in `packages/boards/src/board-geometry.ts`:

| Cap | Holds |
| --- | --- |
| `BOARD_MAX_HTML_CHARS` | a page's source, 131072 characters |
| `BOARD_MAX_SHAPES` | a board's shapes, 500 |
| `BOARD_MAX_BYTES` | a board, 1 MiB |
| `BOARDS_MAX_PER_SESSION` | a conversation's open boards, 64 |
| `BOARDS_MAX_BYTES_PER_SESSION` | a conversation's open boards together, 2 MiB |
| `BOARDS_MAX_PER_STATION` | a station's boards, 64 |
| `BOARDS_MAX_BYTES_PER_STATION` | a station's boards together, 16 MiB |

A closed board is never dropped: each one is kept in its own file under the
state directory, `closed-boards/<sessionId>/<boardId>.json`, and the state
document keeps only its id, name and closing time. History has no count cap.

## Changing a drawing through its source

`flowchartSource` and `reviseFlowchart` are the lens: nothing is stored beside
the board, and the drawing stays the only truth.

`flowchartSource(fullBoard, namespace)` spells the shapes inserted under a
namespace back as source — nodes first, then edges (`-->` for an arrow, `---`
for a line), one header per diagram, `TD`, `LR`, `BT` or `RL` read from the way
most edges run (or, with no edges, from the way the boxes spread), each label
bare when it is plain and quoted when it holds syntax — and returns beside it
`unsaid`, the facts the source has
no words for: a node's colour or link, an arrow's colour or hand route. It does
not guess: a label no source can spell (empty, past 120 characters, or holding
a quote), a shape under the namespace the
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
list when nothing differs, and `unsaid` as `mermaidFlowchart` reports it.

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
  destination: { station: ctx.id, board: 'design' }, board, namespace: 'request42',
})
if (revised.patch.ops.length > 0) await tend.board.patch(revised.patch)
```

## Collision-aware placement

Insertion moves each new diagram as a block past occupied space. Revision keeps
all surviving geometry fixed and moves only new nodes past surviving boxes,
other diagrams, unrelated shapes, and nodes added earlier in the same plan.
Placement is deterministic, follows the diagram direction, and leaves a 70-unit
gap when resolving a collision; a clear requested position stays unchanged. Boxes removed by the revision do not reserve space.

Occupied space is everything in the supplied read (BD-31): boxes, free text
and file cards by the boards package's own bounds, ink by its points and half
its stroke, and each arrow or line by the route the canvas paints, one leg at a
time, so an arrow bars the ground it crosses rather than the rectangle around
it. A block moved past something stops on a whole board unit. Arrow crossings
and label collisions still require visual review. Existing overlaps are preserved. The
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

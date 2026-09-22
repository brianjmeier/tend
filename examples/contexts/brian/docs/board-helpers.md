# Board helpers

Four context actions, shared by every context in this profile whose agents hold a
session board: Workers and PRs. Agents omit `session` and can only use their own
session's boards. Users supply a session currently owned by that context. Neither
action edits another context's board.

- `boardPlace`: add a rectangle, ellipse or diamond below or right of an existing
  box. Supply `board`, new `id`, `kind`, `text`, `anchor`, `relation` (`below` or
  `rightOf`), `gap`, `alignment` (`start`, `center`, `end`), `w`, and `h`.
- `boardFlowchart`: insert one or more Mermaid flowcharts as native editable
  shapes. Supply `board`, `source`, a fresh `namespace`, and either the origin
  `x`, `y` or an `anchor` with a `relation` (`below` or `rightOf`), a `gap` and
  an optional `alignment`. Exactly one of the two: giving both, or neither,
  refuses.
- `boardFlowchartSource`: read a flowchart inserted under a `namespace` back as
  Mermaid source, from the drawing as it is now.
- `boardFlowchartRevise`: give a `namespace` and the whole `source` as it should
  now read; only the differences are patched.

For example, `boardPlace` with `anchor: "plan"`, `relation: "below"`, `gap: 30`,
`alignment: "center"`, `w: 160`, and `h: 80` centers a new box below the plan.
A `boardFlowchart` source can be:

```mermaid
flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
```

The converter accepts `flowchart TD` or `LR`, one directed edge per statement,
plain labels, rectangles, ellipses, diamonds, cycles, and branches. It refuses
edge chains, subgraphs, styles, alternate arrows, and advanced Mermaid syntax.
Limits: 80 nodes, 120 edges, 32,768 source characters, 120 characters per label,
and 500 total board shapes. IDs use the namespace, such as `review1:0:node:A`.

## Several diagrams in one source

One `source` may hold several diagrams. The syntax is simply another header:
every further `flowchart TD` or `flowchart LR` line starts a new diagram, and
the statements under it belong to that one. There are no fences; a stray line
before the first header refuses.

Each diagram is parsed and laid out on its own, and placed as its own block:
the first block sits at the resolved origin, and each next block follows the
one before it — below a `TD` block, to the right of an `LR` block — with a
120-pixel gap. Node IDs may repeat between diagrams, because shape IDs carry
the diagram's index: `<namespace>:<index>:node:<id>` and
`<namespace>:<index>:edge:<n>`. A single diagram is indexed too, as `0`, so a
namespace reused across insertions collides whatever each one's diagram count.

The limits above are totals across every diagram in the source, and the result
is still one additions-only patch: any invalid diagram, duplicate directed edge
or ID collision anywhere in the source refuses the whole insertion, and nothing
is written.

## Placing a diagram against existing content

`boardFlowchart` takes either absolute coordinates or an anchor. With an anchor
the action lays the diagram out once to learn its extent, resolves the origin
with the same rules `boardPlace` uses — the anchor must be a rectangle, ellipse
or diamond that exists exactly once, with finite positive bounds and a
nonnegative gap — and then inserts at that origin. `alignment` defaults to
`start` and lines the diagram's extent up with the anchor, so `center` centres
the whole drawing rather than its first box. The action answers with the
`origin` it used. So a first insertion is not the only one an agent can make
with Mermaid: a second diagram can be asked for beside the first.

Both actions read fresh geometry before issuing an additions-only patch. Existing
IDs refuse instead of overwriting; missing boards can be created by flowchart
insertion, while relative placement needs an existing anchor. Read failures are
not treated as empty boards. `basedOnRevision` records the read revision, not a
compare-and-swap guarantee. Concurrent edits can still affect placement. Inspect
the board after uncertain results before retrying. Placement does not retain a
positional relationship, and text fitting/routing can change geometry. Inspect
the resulting image for overlaps.

## Changing a drawing through its source

Nothing is stored beside the board. The drawing is the only truth, and Mermaid
is a lens on it: `boardFlowchartSource` spells the shapes under a namespace back
as source — nodes first, then edges, one header per diagram, the direction read
from the way the arrows run — and beside it lists what the source has no words
for: `C is green`, `D --> A is routed by hand`, `B is linked to session …`. The
lens does not guess. A label someone hand-edited into something the subset
cannot spell, a shape under the namespace the helper did not draw, or an arrow
that does not join two nodes of its diagram refuses and names the shape; those
are changed with `board.patch`.

`boardFlowchartRevise` takes the whole source as it should now read and patches
only the difference, keyed on node ID and directed pair:

- a node that stays keeps the position, size, colour and link it has, and is
  replaced in place only when its label or kind changed;
- an arrow that stays keeps its route and bends, and is replaced in place only
  when its label changed;
- a node the source drops is removed, its arrows first;
- a new node lands where a fresh layout of the diagram would put it, shifted by
  the median offset of the nodes that stayed — so a drawing someone dragged as
  a whole gains its new node in the right place, and one node dragged far aside
  does not drag the newcomer with it; a new self-cycle bends around the node
  where it actually is;
- a diagram the source gains lands below everything drawn under the namespace;
  one the source loses is removed whole.

The answer carries a summary — `added`, `removed`, `changed`, `kept` — and, when
the source already says what the drawing says, `unchanged: true` with no patch
issued. The same limits and refusals as insertion apply, and a revision is one
patch that refuses entirely if any diagram in the source is invalid.

## One copy, several contexts

The actions live in `lib/board-actions.ts` and the pure helpers in
`lib/board-authoring/`, reached through each context's existing `lib` link, so
there is one copy rather than one per context. A context publishes them by
spreading `boardActions` into its own `actions`. The action contract is identical
everywhere: every action refuses a session that is not the caller's own and not owned by the context they are published in.

The pure helpers were copied from Tend's examples on 2026-09-08 and are kept byte-for-byte
the same as `examples/board-authoring/`. They are owned source; runtime code does not
import the Tend checkout, and normal context source transfer includes them on the devbox.

## The drawing skill

`contexts/workers/board-guidance.ts` adds a prepared Pi skill (`board-drawing`) to the
existing Workers agent program in Work and Personal. It preserves the launch command,
model policy and default Tend guidance. It lays out the practices a good drawing is
written to — one question a diagram, short labels, the relation on the edge, arrows
bound to ids, placement beside existing content, a finding as a colour or one more
node — and then the tools with what each is good at, without ranking them: the agent
picks. New conversations receive the skill; existing conversations retain their
prepared launch files, including the earlier `brian-worker-boards.md`.

Snapshot verification: `bun run check-types:examples` from the Tend repository root.

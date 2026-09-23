# Board helpers

Tend's four board actions (from `tend/kit`), published by every station in this
profile whose agents hold a session board: Workers and PRs. Agents omit `session` and can only use their own
session's boards. Users supply a session currently owned by that context. Neither
action edits another context's board.

- `boardPlace`: add a rectangle, ellipse or diamond below or right of an existing
  box. Supply `board`, new `id`, `kind`, `text`, `anchor`, `relation` (`below` or
  `rightOf`), `gap`, `w`, and `h`, and optionally `alignment` (`start`, the
  default, `center` or `end`).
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

The converter reads the flowchart Mermaid agents write: `flowchart` or `graph`
with `TD`, `TB`, `BT`, `LR` or `RL` (RL and BT run the ranks backwards); chains
(`A --> B --> C`) and `&` groups; `-->`, `-- text -->`, `-->|text|`, dotted
`-.->` and thick `==>` links (drawn as plain arrows, and said so), and `---` as
a line; `[box]`, `(round)`, `([stadium])`, `((circle))`, `[(cylinder)]`,
`{decision}` and `{{hexagon}}` nodes, drawn as rectangles, ellipses and
diamonds; quoted labels holding any characters, and unquoted ones with balanced
parentheses; a target named by bare ID, labelled with its ID; and IDs with
hyphens, as long as the shape ID they make fits (below). `%%` comments and
`style`, `classDef`, `class`, `click` and `linkStyle` lines are read past and
listed in the answer's `unsaid`. Subgraphs refuse, and every refusal names the construct and the
spelling that is accepted. Limits: 80 nodes, 120 edges, 32,768 source
characters, 120 characters per label, 64-character shape IDs, and 500 total
board shapes. IDs use the namespace, such as `review1:0:node:A`, so a node ID
runs to 64 characters less that prefix: 55 under a one-letter namespace.

## Several diagrams in one source

One `source` may hold several diagrams. The syntax is simply another header:
every further `flowchart` or `graph` header line starts a new diagram, and
the statements under it belong to that one. There are no fences; a stray line
before the first header refuses.

Each diagram is parsed and laid out on its own, and placed as its own block:
the first block sits at the resolved origin, and each next block follows the
one before it — below a `TD` or `BT` block, to the right of an `LR` or `RL`
block — with a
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

## Tend's, from the kit

The actions and the pure helpers are Tend's, in `tend/kit` (ST-08); nothing of
them lives in this profile any more. Workers and PRs publish them by spreading
`boardActions`, imported from `tend/kit`, into their own `actions`. The action
contract is identical everywhere: every action refuses a session that is not
the caller's own and not owned by the station it is published in. See Tend's
[board authoring](../../../../docs/board-authoring.md).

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

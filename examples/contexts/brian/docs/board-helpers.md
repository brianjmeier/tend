# Board helpers

Two context actions, shared by every context in this profile whose agents hold a
session board: Workers and PRs. Agents omit `session` and can only use their own
session's boards. Users supply a session currently owned by that context. Neither
action edits another context's board.

- `boardPlace`: add a rectangle, ellipse or diamond below or right of an existing
  box. Supply `board`, new `id`, `kind`, `text`, `anchor`, `relation` (`below` or
  `rightOf`), `gap`, `alignment` (`start`, `center`, `end`), `w`, and `h`.
- `boardFlowchart`: insert a simple Mermaid flowchart as native editable shapes.
  Supply `board`, `source`, a fresh `namespace`, and the origin `x`, `y`.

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
and 500 total board shapes. IDs use the namespace, such as `review1:node:A`.

Both actions read fresh geometry before issuing an additions-only patch. Existing
IDs refuse instead of overwriting; missing boards can be created by flowchart
insertion, while relative placement needs an existing anchor. Read failures are
not treated as empty boards. `basedOnRevision` records the read revision, not a
compare-and-swap guarantee. Concurrent edits can still affect placement. Inspect
the board after uncertain results before retrying; use normal patches to revise
existing diagrams. Placement does not retain a positional relationship, and text
fitting/routing can change geometry. Inspect the resulting image for overlaps.

## One copy, several contexts

The actions live in `lib/board-actions.ts` and the pure helpers in
`lib/board-authoring/`, reached through each context's existing `lib` link, so
there is one copy rather than one per context. A context publishes them by
spreading `boardActions` into its own `actions`. The action contract is identical
everywhere: `boardPlace` and `boardFlowchart` refuse a session that is not the
caller's own and not owned by the context they are published in.

The pure helpers were copied from Tend's examples on 2026-09-08 and are byte-for-byte
the same as `examples/board-authoring/`. They are owned source; runtime code does not
import the Tend checkout, and normal context source transfer includes them on the devbox.

## The drawing skill

`contexts/workers/board-guidance.ts` adds a prepared Pi skill (`board-drawing`) to the
existing Workers agent program in Work and Personal. It preserves the launch command,
model policy and default Tend guidance. It asks agents to write the flowchart text
first — that text is the node list and the edge list, and the rules about labels,
nodes and edges are rules about that text — then to hand it to `boardFlowchart`,
keeping ordinary `board.patch` for editing what already exists, grouping, links and
anything the subset refuses. New conversations receive the skill; existing conversations
retain their prepared launch files, including the earlier `brian-worker-boards.md`.

Snapshot verification: `bun run check-types:examples` from the Tend repository root.

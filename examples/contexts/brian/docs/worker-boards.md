# Worker board helpers

Workers owns two context actions, available to its agents and the user. Agents
omit `session` and can only use their own session's boards. Users supply a session
currently owned by Workers. Neither action edits another context's board.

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

The pure helpers in `contexts/workers/board-authoring/` were copied from Tend's
examples on 2026-09-08. They are owned source; runtime code does not import the
Tend checkout, and normal context source transfer includes them on the devbox.

`contexts/workers/board-guidance.ts` adds a prepared Pi skill to the existing
Workers agent program in Work and Personal. It preserves the launch command,
model policy and default Tend guidance. It asks agents to use boards when helpful,
preserve human content, use these helpers, and inspect results. New conversations
receive the skill; existing conversations retain their prepared launch files.

Snapshot verification: `bun run check-types:examples` from the Tend repository root.

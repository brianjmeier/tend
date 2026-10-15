# A station tool draws on an agent's board for it

Date: 2026-10-15
Status: accepted. Brian's rulings on Workers workflows, 2026-10-15, with his
correction of the same day on who holds power over the board.

## Context

Workers workflows were drawn by their agents: stage boxes, arrows, task cards
and headings at free coordinates, which `defineWorkflow` and `planTasks` then
named by shape id. Workers only recoloured and linked them, and drew chips
and the orchestrator's card itself. Nothing kept the drawing connected: on
the `rls-build` board the orchestrator's card hung below the frame with no
edge, root tasks and `delegate { node }` entered stages from nowhere, and
task cards drew Workers a second time.

Brian ruled that agents give structure only and Workers lays out and draws the
whole workflow, as a pure function of the record. The first cut of that
ruling had core lock the shapes a station draws (station-owned shapes that
`board.patch` refuses to touch). Brian corrected it the same day:

> The orchestrator should get assistance and tools from Workers; it is not
> that the station takes control. The agent knows that the way to create a
> workflow is to delegate that part to a tool the station handles. It is the
> agent lending control, not the station taking over — a subtle power
> difference that keeps the agent owner of its board.

## Decision

1. **The board stays the agent's.** Core adds no lock and no ownership.
   `board.patch` refuses nothing because a station drew a shape.
2. **Provenance, not ownership.** Any board shape may carry `drawnBy`: an id
   (1–64 characters) naming who drew it. It round-trips, clones and rides a
   `set`; the catalogue says it is a record, never a lock. Core knows nothing
   about workflows or about which drawer means what.
3. **The tool keeps its own invariants on what it draws.** Workers marks its
   workflow shapes `drawnBy: "workers"`, groups them, and reconciles them with
   its record on every draw: connected graph with the orchestrator at the
   root, no overlaps, everything in the frame, arrows never across a card. A
   shape changed or erased by hand is drawn back, and the tool's next answer
   says how many it drew back. Moving the frame moves the drawing.
4. **Structural refusals are the tool's validation**, not core's: a node no
   edge from the orchestrator reaches, `delegate`/`enter`/a root task without
   an edge from the orchestrator, and a re-define that would strand a node.
5. **Guidance frames it as lending.** Workers' skill text says: to create or
   change a workflow, use Workers' workflow tool; it draws for you; the board
   stays yours.

## Consequences

- Any station tool that draws for an agent (Mermaid conversion, tables,
  workflows) can mark and find its drawing the same way; ids with a namespace
  prefix keep working beside it.
- An agent can still break the drawing by hand; it lasts until the next draw.
  A warning on the agent's own `board.patch` would have to come from the
  tool's guidance or answers, never from a core refusal.
- `drawnBy` is declared by the drawer, so it is not proof of who drew a
  shape. Workers also requires its id prefix before it treats a shape as its
  own.

## Rejected

- **Station-owned shapes that core refuses to change** — inverts the
  relationship: the agent would no longer own its board.
- **Keeping agent-drawn boxes and arrows** — nothing can keep a free-hand
  drawing connected or uncluttered.

# Workflows

A Worker (the orchestrator) runs a workflow: stages, each a station it owns
(a node) that its sub-Workers work in, and tasks that wait on each other.
Workers offers the workflow tool; the orchestrator lends it the drawing.

## Who owns what

- **The orchestrator owns its board.** Workers draws the workflow on it as
  the orchestrator's delegate, and only because the orchestrator asked
  through `defineWorkflow` or `planTasks`. Core locks nothing: the agent may
  move, edit or remove any shape, and draw whatever else it likes beside the
  workflow.
- **Workers owns the workflow's drawing.** It marks every shape it draws
  `drawnBy: "workers"` and puts them in one group (`wf-<owner hash>`), so a
  drag moves the whole drawing. Each draw reconciles the board with the
  record: an erased arrow is read as a removed edge, so `next` and
  `delegate` refuse it and the orchestrator is mailed; when removing it would
  leave a stage hanging off nothing, the arrow is drawn back and the mail says
  so. `defineWorkflow` restates every edge it lists. Any other workflow shape
  changed or erased by hand is drawn back, and the next `defineWorkflow` or
  `planTasks` answer says how many (`redrew`).
  A drawing the board refuses leaves the structure saved, and that answer
  says why (`notDrawn`). Moving the frame moves the drawing: the frame's
  position is adopted as the workflow's place.
- **Its place is clear of everything else on the board.** A first drawing
  stands to the right of all that is there, top-aligned, never below it: a
  page is drawn as tall as its content, so nothing may go below a page. The
  bounds are the kit's (`occupiedBy`): every shape, text and arrows included.
  A drawing the person drags stays where it was put on the next draw, even
  over a page. After that, a drawing that meets a page, or a shape it did
  not already lie over, is placed afresh the same way: a page drawn taller
  than it was framed sends the drawing clear of it. A drawing put over the
  agent's own shapes stays there until it grows into something new.
- **It moves boards on request.** A `defineWorkflow` naming
  another board draws the workflow there and removes Workers' drawing
  (`drawnBy` and prefix) from the old board, saying so in `movedFrom`; the
  agent's own shapes there stay.
- **The record owns the structure** (`workflow-record.ts`, version 5): nodes,
  edges, tasks and task arrows, with no shape ids or coordinates, plus the
  drawing's place and a fingerprint of each shape as last drawn.

## Connected by construction

The orchestrator is the root, `"orchestrator"` in edges.

- Entering a stage is a declared `spawn` edge from `"orchestrator"`.
  `delegate { node }` and `enter` from Workers are refused without one, and
  so is a task that waits on nothing in a node without one.
- `defineWorkflow` refuses any node that no path of edges from
  `"orchestrator"` reaches (`Node "x" would hang off nothing`), including a
  re-define that drops the last edge into it.
- `planTasks` refuses unknown nodes or tasks, a task waiting on itself, more
  than one `move` into a task, and cycles.

## Layout

`layoutWorkflow(record, at)` in `workflow-layout.ts` is pure and
deterministic:

- The orchestrator's card, headed by the workflow's name and linked to the
  orchestrator, sits top-left inside the frame.
- Stages sit in a row, ordered by longest path from the root
  (`stageOrder` in `workflow-graph.ts`; a back edge counts for nothing).
- Under each stage hangs its column: a muted chip for each task not yet on a
  Worker, then one chip per Worker that stood there, in stay order, kept for
  good. A chip links its Worker and carries its task's id as its label; a
  `move` gives the Worker a chip in the next column.
- Columns are separated by fixed gutters. A channel above the stage row
  carries back edges (review → build); one below it carries forward edges
  that skip a column and task arrows that cross columns. Every arrow has its
  own lane, its own ports on the cards it joins and its own track in each
  gutter, so no two arrows share a stretch. Arrows run only through gutters
  and channels, with corners padded so smoothing stays there, so they never
  cross a card.
- The frame is four lines and contains everything; being lines, it leaves
  the board's label placer free to set each label on its own arrow, clear of
  other labels, cards and arrows.

`workflow-layout.test.ts` holds these as properties over 300 generated
workflows.

## Records drawn by an agent (version 4)

A version-4 record named the agent's own boxes, arrows and cards. It is read
as version 5:

- nodes, edges and tasks are kept;
- a `spawn` edge from `"orchestrator"` is inferred into each node a Worker
  entered without a recorded edge (delegated, entered, or a task that waited
  on nothing), and into any node still unreachable;
- the shape ids it named are removed on the next draw, which `settle` runs
  for every record not yet placed, and the old frame's place is kept when
  the new drawing fits there;
- loose text the agent drew inside the old frame (a "Tasks" heading, a
  label) that the record never named is removed too;
- the orchestrator is mailed once with what was inferred and what text was
  removed.

Every other shape of the agent's is left alone.

# Workflows from the blocks we already have

Status: built on PR #445 (2026-09-30). Brian's ask: organise the
concepts as a glossary, and show how workflows use the same building blocks
instead of reinventing them.

## 1. Glossary

### Tend core (the public SDK and current architecture)

| Term | What it is |
| --- | --- |
| **Station** (was *context*) | A unit of user configuration: machine, program catalogue, actions, optional loop and view. **Holds sessions.** |
| **Owned station** | A station hosted by a session, not discovered from the stations root (`tend.stations.host`, ADR 2026-09-17). Retired when its owner session leaves. No loop, no view build; it may not host further stations. |
| **Session** | One running program (Pi, Claude Code, Codex, OpenCode) owned by exactly one station. Its program is a fact for life. |
| **Program** | What runs inside a session, chosen from the station's catalogue (`agentProgramsFor`). |
| **Action** | A named closure a station serves as a tool to the sessions it holds (or to the person). |
| **Grant** | A revocable authority for **one session**: extra tools or actions beyond its station's. |
| **Move / Arrival** | A session changes station and keeps its conversation; the destination's `arrival` runs. |
| **Spawn** | A station creates a new session. |
| **Mail / Request** | Mail goes to a session; a request goes to a station and is answered once. |
| **Lifecycle owner** | The station whose hooks archive, delete and restore a session. It stays with the session through moves. |
| **Board / shape link** | A drawing surface; a shape can link one session, and pressing it opens that session. |

### Brian's Workers station (userland, `examples/stations/brian`)

| Term | What it is |
| --- | --- |
| **Worker** | A session plus its roster line: goal, role, supervisor, workspace, outcome (`lib/roster-entry.ts`). |
| **Sub-worker** | A background Worker with a supervisor. It is grouped under that supervisor, capped by `depthLimit`, and its supervisor is mailed when it settles. |
| **Workflow** | Not a thing Tend knows. An orchestrator Worker, the nodes it owns, and its board. |
| **Node** | An owned station inside a workflow: **the thing that holds 0..n Workers**, with defaults (prompt, program, model, effort) and optional actions of its own. |
| **Box** | A node's stage box, drawn by Workers on the orchestrator's board from the node's title (2026-10-15). |
| **Edge** | A declared way into or between nodes, from a node or from `"orchestrator"`, the root: `move` (the same Worker goes on) or `spawn` (a new sub-worker starts there; the one that took it stays, done). An edge can carry a handoff. |
| **Task** | Any piece of work an orchestrator plans: a goal, the node it starts in, and the tasks it waits on; Workers draws it as a label on its Worker's chip. Its Worker may go through several nodes; its `leave` outcome makes it done or failed. No tracker ref. |
| **Task arrow** | A task's `after` entry, drawn chip to chip: the task it reaches waits until the one it leaves is done, then `move` (that same Worker goes on into the task's node) or `spawn` (a new Worker starts on the upstream's pushed branch). A failed upstream holds the task and mails the orchestrator. |
| **Handoff** | A named, typed artefact (text, file or files) carried along an edge. |
| **Orchestrator** | The Worker that owns a workflow's nodes. Any program can orchestrate. |

Your framing, in these words: a node is to Workers what a station is to
sessions, a holder with its own tools. It stays a station. It is owned by the
orchestrator's session, and its view and loop belong to its owner.

## 2. Where the workflow code rebuilt an existing block

| Rebuilt in `workers/workflows/` | The block that already covers it |
| --- | --- |
| `nodeMachineSource`: the node's machine and program are **captured as source text and replayed** (`workflow-node.ts:461`). This only works for Pi. Claude Code, Codex and OpenCode fall back to the untaught shipped programs, which is the mixed-provider bug. | Station machine and program catalogue. An owned station should **inherit its owner station's** machine and catalogue. |
| The node kit, a ~300-line source string copied into every node tree (`next`, `leave`, `report`, `delegate`), plus `workflow-inbox.ts` relaying its lines back to Workers as requests. | Actions. Workers could **serve those actions to sessions in the stations it owns**, so the verbs run in Workers directly with no copy and no inbox. |
| `occupants` in the record, kept in step by hand on every move. | The snapshot already says which station holds each session. Occupancy is derived; only the history of past stays needs recording. |
| `link` holds only the most recent occupant, so other Workers in a box can't be tapped. | A shape link. Let it **link a station** too: the box shows the node's sessions, each one tappable. |
| `WorkflowPlan` diagram and node panel on the desk, beside the board. | The board. |
| Per-node tools only through the copied tree's `actions.ts`. | The node station's own actions (kept), and **Grants** for tools on one Worker. |

## 3. Proposal

### Three neutral core changes (each needs your approval as an SDK change)

1. **Owned stations inherit their owner's machine and programs.** `stations.host`
   takes no machine. The owned station runs on its owner station's machine,
   with the same program catalogue. Nothing here is workflow-specific: it is
   what "owned" should mean. Removes `nodeMachineSource` and fixes mixed
   providers for every program.
2. **An action can be served to sessions in the stations you own.** A new
   access level beside `user`, `station` and `all`, something like
   `access: "owned"`: Workers declares `next`, `leave`, `report` and
   `delegate` once, and a Worker standing in a node gets them. Removes the
   copied kit, the node inbox, and the "tree written before SDK-08 runs the
   old kit" branch.
3. **A shape can link a station.** The box shows that station's sessions,
   each with its state word, and pressing one opens its conversation. Removes
   the multi-occupant gap without Workers adding chip shapes.

### What the Workers station keeps (smaller)

- **Record:** nodes (defaults, `program`, typed `produces` and `consumes`),
  edges with handoffs, the history of past stays, and the frame and owner
  card. No occupants, trees, kit or activation digests.
- **Verbs:** `define` (reads the board, hosts one owned station per box), `enter`,
  `delegate {node}` (a new sub-worker, launched on the node's program), and
  `next`, `leave` and `report` served to Workers standing in owned nodes.
- **Board rules 1–5** stay, except that the box gets a station link instead of a
  session link.
- **Mixed providers:** a node declares `program`. `spawn` into a node uses it.
  `move` keeps the Worker's own program, since a conversation never switches
  program. `define` refuses a `move` edge between nodes on different programs.
- **Per-worker tools:** Grants, as they exist today.

### What goes

`workflow-node.ts` (kit string, machine source, node tree), `workflow-inbox.ts`,
occupancy bookkeeping, `workflow-plan-diagram.tsx`, `workflow-node-panel.tsx`,
the node rows in the Workers list, and `promote`/`landPromotion` (Brian's
2026-09-30 answer).

## 4. Where I push back, and open questions

- **A node is not a Worker.** A node holds Workers, and a Worker passes through
  nodes. Merging them makes "one conversation moving through stages" hard to
  express. Both are already first-class: a node is an owned station, and a
  Worker is a session plus its roster line.
- **Box is not a separate concept.** It is the node's shape. Keeping "box" as
  a word only for the drawing avoids a third concept.
- **Promote comes back cheaply here.** An owned station that proves useful is
  already a station. Promoting it is releasing ownership into the stations
  root. You said drop it; say if you want it back.
- **Nesting.** An owned station may not host further stations today (ADR §3).
  Nested workflows would mean a Worker inside a node owning its own nodes.
  The owner is a session, so that is allowed in principle, but it needs the
  node to serve `define`, which change 2 gives for free. Is nesting in scope
  for the first cut?
- **The Claude-native branch** (`codex/claude-native-workflows`): Claude's own
  `agent()` members are not Tend sessions, so they can't sit in a node or be
  tapped. A Claude orchestrator should use `delegate` like any other
  program. I'd shelve the branch.

## 5. Brian's answers, 2026-09-30

- **Start fresh.** The node-station workflows in `workers/workflows/` are
  deleted: the module, the `worker-workflows` skill, the desk's Plan region,
  the workflow and node rows, the delegate `node` and `handoff` inputs, and
  the visual fixtures. The core session-owned station primitive
  (`tend.stations.host`) stays; the rebuild uses it.
- **Box defaults and typed handoffs stay** in the rebuild.
- **Promote comes back**, as releasing an owned station into the stations root.
- **No nesting** in the first cut.
- **The Claude-native branch is shelved.**
- **Mixed providers on a `move`:** start without it. Later a station can carry
  a Worker across programs by compacting it, exporting its transcript, and
  starting a Worker on the target program with that transcript as its brief.
  So `define` does not have to refuse such an arrow for ever.

## 6. What was built, 2026-09-30

Two of the three proposed core changes turned out unnecessary. The one core
change is the first.

1. **Owned stations run their owner's machine and programs**
   (`apps/daemon/src/stations/station-hosting.ts`, `runsOn`). The owner's
   station id was already persisted in `owned-stations-v1.json`; it is now
   kept in memory, and the declared facts, agent program, catalogue and read
   scope answer from that station.
2. **No new action access level.** A node's `tend.station.ts` grants its
   sessions `actions.workers.{next,leave,delegate}`, and those verbs are
   `access: "all"`. That was already enough for the tools to reach a
   sub-Worker standing in a node.
3. **No station link.** Workers draws a chip — its own small linked box —
   under a node's box for every other Worker who stood there. The box links
   the first one standing, else the last who stood, so a finished stage
   still opens its Worker. The shape link stayed session-only.

The renderer change: a linked board card prints the program face (mark,
model, effort) at its state row's end, cut to the room the word leaves,
dropping the effort before cutting the model.

The Workers module (`examples/stations/brian/stations/workers/workflows/`):
the record, the handoff store (salvaged), the node tree, the board rules
(salvaged and extended with chips), and the verbs `defineWorkflow`,
`enter`, `next`, `leave` and `delegate { node, handoff? }`. The orchestrator
stays in Workers; only its sub-Workers stand in nodes, which is what lets
Workers move them through the daemon's owner door.

A `delegate { node }` launch carries its destination on the durable launch
recipe (`workflow: { owner, node, from?, handoff? }`, opaque to the
delegation), so acceptance is the one durable write. The landing hook takes
it into its node, and Workers' loop sweeps the roster every tick, so a
landing nobody heard — a reload in between — still goes in, once. A refused
launch discards the handoff stored for it.

An owned station publishes its owner's agent, prepares no catalog of its
own, and must declare its owner's machine; the node tree still writes it
explicitly, because every station declares its machine (`packages/tend/src/index.ts`).

Not built yet: promotion, nested workflows, and the cross-program move by
transcript handoff.

Follow-up (Brian, 2026-10-01, D5): attach files to a message sent with `sessions.send`.

## 7. Order, if accepted

1. Core 1 (inherit machine and programs), then delete `nodeMachineSource`. Mixed providers work.
2. Core 3 (station link), then boxes show every Worker and tapping opens a conversation. Retire the desk diagram.
3. Core 2 (`owned` access), then delete the kit and inbox. Move the verbs into Workers.
4. The visual pass on the board at desktop and phone widths.

## 8. Connected by construction (Brian's rulings, 2026-10-15)

A workflow board whose nodes are not all connected is now impossible to
build. The `rls-build` board showed why: agents drew stage boxes, arrows,
task cards and headings at free coordinates, Workers only recoloured them,
the orchestrator card sat below the frame with no edge, root tasks and
`delegate { node }` entered stages from nowhere, and task cards duplicated
Workers already drawn as chips.

- **The agent gives structure; Workers draws.** `defineWorkflow { board,
  name, nodes: [{ id, title, prompt, program, model, thinkingLevel,
  produces }], edges: [{ from, to, kind, carries, path }] }`, every field
  required: `"default"` picks Workers' default program, model or effort,
  `[]` produces nothing, `carries: "nothing"` and `path: "handoffs"` say an
  edge carries none or leaves files in the handoff store, and
  `planTasks { tasks: [{ id, node, goal, after: [{ task, kind }] }] }` take
  no shape ids or coordinates.
- **The power relationship.** The orchestrator stays the owner of its board.
  It asks Workers' workflow tool to draw the workflow for it, lending it that
  part of the board; the station does not take the board over. The one core
  change is provenance, not ownership: a shape may carry `drawnBy`, a record
  of who drew it that Tend never refuses on. Workers recognises and redraws
  its own drawing from it and from its id prefix, and says in its next answer
  when it drew back shapes changed by hand. See
  [ADR 2026-10-15](../../docs/adr/2026-10-15-a-tool-draws-for-its-agent.md).
- **The orchestrator is the root.** Entering a stage is a declared `spawn`
  edge from `"orchestrator"`; every node must be reachable from it; `delegate`,
  `enter` and a task that waits on nothing are refused without that edge; a
  re-define that would strand a node is refused.
- **One drawing per Worker.** A task is a label on its Worker's chip; a
  queued task is a muted chip at the top of its node's column; task arrows run
  chip to chip. Every Worker who stood in a stage keeps its chip, in stay
  order.
- **Layout is pure.** `layoutWorkflow(record, at)`: root card top-left, stages
  in a row by longest path, columns under stages, fixed gutters, a channel
  above the stage row for back edges and one below it for the rest; arrows
  only in gutters and channels; the frame holds everything. Property-tested.

How it is built, and how version-4 records are adopted:
`examples/stations/brian/stations/workers/workflows/README.md`.

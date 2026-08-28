# Whiteboard + workflow board — framing (draft, 2026-08-27)

*Not a decision record. Questions for Brian at the bottom; nothing here
is folded in as decided.*

## 0. One sentence

**The plan is the board, and the board becomes the run.** A node drawn
while planning is a future session; when the plan runs, the node holds a
session id and paints that session's facts. The two goals (whiteboard
with the agent / visualize the workflow) are one artifact seen at two
times, not two features.

## 1. What already exists (the substrate)

| Need | Tend already has | Gap |
|---|---|---|
| The agent draws | `tend.draw` (region) via a context action the agent calls through the one `tend {command,input}` tool | none — a `plan.patch` action |
| The user draws | view `dispatch` → context action | none |
| A rich renderer | context view (`tend.view.tsx`, `@ui/` kit, pure local modules) | need to prove a browser layout lib (elkjs/dagre) bundles; otherwise hand-rolled layout |
| A node becomes a session | `sessions.spawn {contextId, conversation:{prompt}}` | none |
| Node status | `ConversationSummary` {status, statusLine, contextPercent, pendingRequests}, `alive`, card draws, mail | a "done" signal — today only settled/rest |
| Sessions move | `sessions.move` + `arrival` | none |
| Zoom in/out | views.md overview↔focus fold (renderer state) | focus must also reach the *agent* |
| Chat + board at once | Stage shows ChatPanel **instead of** the region for a conversation session | **core: a split stage** |
| Ephemeral contexts | none of the ten verbs creates a context | **core gap** — or model them as groups |

Everything in the first column that has "none" in the third is a
context-code job: the whiteboard can be a context in brian-setup
(`planner`) with zero daemon changes. Two core items (split stage,
ephemeral contexts) and one spike (layout lib in the view bundle).

## 2. The document (what a region draw would hold)

```ts
type Plan = {
  nodes: Record<NodeId, {
    title: string
    spec?: string            // markdown, written while zoomed in
    parent?: NodeId          // hierarchy = zoom levels
    pin?: { x: number; y: number }   // user-placed; absent = auto-layout
    run?: {                  // absent until the plan runs
      target: { contextId: string; machine?: string }
      sessionId?: string     // the binding; the view resolves it live
      state?: "planned" | "running" | "waiting" | "done" | "failed"
    }
  }>
  edges: Array<{ from: NodeId; to: NodeId; kind: "then" | "needs" | "spawns" | "moves" }>
  focus?: NodeId             // what the conversation is currently speccing
}
```

Stable ids are the whole point: the agent patches by id, the user drags
by id, the run binds by id, status returns by id. Free-form strokes and
mermaid text both lose the id; mermaid can be an *input shorthand* the
agent hands to `plan.patch`, never the store.

## 3. The loop

1. **Whiteboard.** User talks; the planner conversation calls `plan.patch`
   (add/rename/connect/group). The user drags, connects, deletes on the
   canvas; each is a dispatch to the same action. Layout is automatic
   until the user pins something (user state beats author hints — the
   standing law).
2. **Zoom.** Opening a node = focus. The sub-graph and the node's spec
   take the stage; the plan sets `focus`. The agent learns the focus
   (open question 3) and writes `spec` through `plan.patch`.
3. **Spec until whole.** Repeat 2 across nodes. A node with a spec and no
   children is a leaf = a unit of work.
4. **Run.** `plan.run` (user-only action, or the agent proposes and the
   user presses) walks leaves by edges: `sessions.spawn` into the target
   context with `spec` as the prompt, records `sessionId`. `spawns` and
   `moves` edges are drawn from what actually happens (a worker spawning
   a sub-worker, a session moved by `arrival`), not only from the plan.
5. **Status.** The view resolves each `sessionId` against the snapshot
   (`useSessionIndex`): alive, status word, the agent's hand line, mail
   count. The node *is* the session card, at plan scale.

## 4. Questions (options, then my lean)

**Q1 — What is the whiteboard, in Tend's law?**
(a) a context (`planner`) — draw/view/actions, lives in brian-setup;
(b) a core Tend surface like the chat.
Lean: (a). It exercises every seam we just built and needs no daemon
work for the first three loop steps. (b) violates "Tend interprets nothing".

**Q2 — The stage while planning: what is on it?**
(a) the planner region view is the stage; the conversation opens as a
column beside it (t3code's chat+diff shape);
(b) the chat is the stage; the diagram is a panel inside the chat;
(c) two windows (attachment window for one of them).
Lean: (a) — it is one core change (a split stage for a session whose
context asks for it) and it generalises: any context could put a view
beside a conversation.

**Q3 — How does "zoomed into node X" reach the agent?**
(a) the view's dispatch writes `focus` into the draw and the *agent
reads it* via a `plan.read` action when it wants;
(b) Tend sends mail to the conversation on every focus change;
(c) a system-prompt/brief re-read at each turn (the babysitter pattern —
`@brief` re-read on wake).
Lean: (a)+(b) light: mail is speech, cheap, and already durable; the
agent also has the read for when it wants the whole plan.

**Q4 — Is the node's planning conversation the same session that later
executes it?** ("sessions move between contexts")
(a) yes — the leaf's conversation is moved from `planner` into `workers`
and told "build it";
(b) no — the spec is the artifact; execution spawns a fresh session with
the spec as prompt; the planning history stays with the planner.
Lean: (b) for leaves (clean context windows, cheaper); (a) is what
`moves` edges draw when it *does* happen (a worker handed to reviewers).

**Q5 — Ephemeral contexts: real or drawn?**
(a) a real context instantiated at run time from a template (needs a new
verb + discovery + teardown — core arc);
(b) a *group* on the plan: several sessions in one existing hosting
context (`workers`), drawn as a region-within-the-region.
Lean: (b) first; if the plan later needs its own loop/actions/arrival
per group, that is the evidence for (a).

**Q6 — Layout: auto, manual, or both?**
(a) auto only (dagre/elk), the agent never places;
(b) manual only, agent places by x/y;
(c) auto unless pinned.
Lean: (c) — agents are bad at coordinates and users hate boxes that
jump. Needs the bundle spike.

**Q7 — "Done" for a node.** Settled/resting is not done.
(a) the worker calls `plan.report {nodeId, outcome}` (an action);
(b) the planner context's loop reads mail / a convention file;
(c) the user marks it.
Lean: (a), with (c) as override.

## 5. Immediate value — the first slice

**S0 (one session's worth):** `planner` context in brian-setup: `Plan`
type, `plan.patch` + `plan.read` actions, a read-only view that draws
nodes/edges with a hand-rolled layered layout, one conversation session
spawned with a brief that says "you have plan.patch". Open the planner
region and the conversation in the two panes we have today (region in
the rail, chat on stage) and see the agent draw.
Proves: agent→board round-trip, the document shape, whether the view
bundle takes a layout lib.

**S1:** user pen — drag/pin, add, rename, connect, delete via dispatch.
**S2:** zoom + spec + focus mail (Q2 split stage lands here or before).
**S3:** run + status binding (Q4/Q7).
**S4:** spawn/move edges drawn from events; groups (Q5b).

## 6. Rulings (Brian, 2026-08-27)

Q1 **(b) core** — boards and drawing belong to Tend's core, not the
user-config layer. Q2 (a) split stage. Q3 (a)+(b). Q4 (b) for leaves,
`moves` edges drawn when a move actually happens. Q5 deferred. Q6 (c)
auto unless pinned. Q7 (a) worker reports, (c) user override.

## 7. Reframe under Q1=(b): the plan is a core noun

Precedent: the chat surface. Conversations are core (a `run` arm on the
session record, `ConversationSummary` on the wire, `ChatPanel` in the
renderer, `sessions.configure` in the catalogue) even though what the
agent *says* is never interpreted. The plan follows the same line: Tend
owns the **structure** (nodes, edges, specs, bindings, focus) and never
the **meaning** (what a node is for is text the author wrote).

What core ownership adds, layer by layer:

| Layer | Adds |
|---|---|
| State document (`state-document.ts`) | a `Plan` type, hostile-decoded, one writer, on the wire in snapshots; node `run.sessionId` is a durable binding like `lifecycleOwner` |
| Catalogue (`src/tend/index.ts`) | verbs, mechanically served to agents + app: `plan.patch` (draw), `plan.report` (Q7 — a bound session on its own node, or the user), maybe `plan.run` |
| Spawn | `sessions.spawn` accepts `plan: {planId, nodeId}` and records the binding — the node learns its session at accept, not by a later patch |
| Renderer | `PlanCanvas` beside `ChatPanel` on the stage (Q2a); overview↔focus fold reused for zoom; drag/pin/connect dispatch `plan.patch` |
| Mail | focus changes mail the planner lane (Q3b) |

Nothing in brian-setup. No context code involved until a node *targets*
a context to spawn into.

## 8. New questions Q1=(b) opens

**Q8 — Who owns a plan?**
(a) the planner conversation session — `plan` is a session fact like
mail; the stage of that session is [canvas | chat]; archive the session
and the plan goes with it;
(b) a top-level entity (`plans` arm beside `contexts`/`sessions`), its
own region on the Board, with a `planner: sessionId` pointer; the
planner can be replaced, the plan outlives it;
(c) owned by a context (the one whose conversation you planned in).
Lean: (b). A plan spans contexts (nodes spawn into `workers`,
`reviewers`…) and outlives the lane that drew it; (a) is the cheaper
first cut and can migrate, (c) contradicts "core, not user-config".

**Q9 — Who advances the run?**
(a) the planner agent: it has `sessions.spawn`, `sessions.await`, mail,
and `plan.patch`; the daemon stores, binds, and paints — nothing more;
(b) a daemon plan-runner honoring `then`/`needs` edges (a scheduler in
core);
(c) (a) now, (b) when the plan needs to run with no planner alive.
Lean: (c). (a) is immediate value and keeps "Tend interprets nothing"
intact — the daemon never decides what happens next.

**Q10 — The name.** The canvas is already "Board" in the app. The new
noun: `plan` / `sketch` / `map` / `board` (renaming the canvas)?
Lean: `plan` — it is what the thing is at both times ("the plan is
running").

**Q11 — Verb granularity.** (a) one `plan.patch` taking a list of ops
(add/remove/set/connect/pin/focus) — one tool, one schema; (b) a verb
per op. Lean: (a) — the D8 line ("the agent's palette is one tool")
already argues it, and one op-list keeps a drag from being ten calls.

## 9. Slices under (b)

S0 — **document + verb + read-only canvas**: `Plan` in the state
document, `plan.patch` in the catalogue, a `PlanCanvas` with hand-rolled
layered auto-layout drawn on the stage beside the chat for a
conversation that has a plan. The agent draws by calling `tend plan.patch`.
S1 — **user pen**: drag/pin, add, rename, connect, delete → `plan.patch`.
S2 — **zoom**: node focus (fold), spec panel, focus mail to the planner.
S3 — **run + status**: spawn with binding, node paints the bound
session's facts; `plan.report`.
S4 — **spawn/move edges** from events; groups (Q5 when it comes).

## 10. Rulings round 2 (Brian) — boards, not plans

Q8 (a) — the board belongs to the conversation session. NOT because it
is cheaper: **"plan" gives the board a semantic meaning.** The verb Tend
provides is "agents and humans draw/diagram/write on a shared canvas";
what they do there is the user's business. Build the primitive, not the
use case. Q9 — answered with primitives too: the agent *links* an
element to a worker; the linked element renders that session's facts
(the same visualization the context already has for it); a worker that
spawns a worker can link the child to a new element. Tend imposes no
semantics; the workflow is drawn, not interpreted.

Note: this is the 2026-07-17 board-api ruling reborn ("handwriting is a
renderer voice over structured components; refs point at Tend entities
by id only; vocabulary is domain-free") — that design was dropped with
the fresh canvas, and its anti-coupling law is what Q8 just restated.

## 11. The primitives

**Board** — a session fact on a conversation (like mail): elements +
edges, bounded like a mailbox, on the wire in the snapshot so `tend
board` / the app / any reader sees it.

```ts
type Board = {
  revision: number
  elements: Record<ElementId, {
    text?: string                 // markdown; Tend never reads it
    parent?: ElementId            // nesting = zoom levels (structure, not meaning)
    pin?: { x: number; y: number } // user-placed; absent = auto-layout (Q6c)
    link?: { session: string }    // THE one binding: a ref to a Tend entity by id
  }>
  edges: Array<{ from: ElementId; to: ElementId; text?: string }>
  focus?: ElementId
}
```

Three kinds fall out without a `kind` field: an element with text and
no link is a **note**; with children a **group**; with a link it draws
**the session** — the kit's `SessionCard` (facts + both draw slots + mail),
labelled by its text. "The board reacts when the worker starts/finishes"
is nothing but the linked card re-rendering from the snapshot.

**One verb, `board.patch {ops: [...]}`** — ops: `add`, `set`, `remove`,
`connect`, `disconnect`, `pin`, `link`, `unlink`, `focus`, `clear`.
Served mechanically to the agent (one tool) and the app (dispatch from
drag/connect/type). `plan.report` is gone: "done" is text the worker
writes on its own element, or a note the user writes — no status enum
in core.

**Spawn trees:** a worker spawned by the planner has `board.patch` on
the board it is linked on (scope rule below), so it draws and links its
own children. Nothing automatic.

## 12. Questions round 3

**Q12 — Who may draw on a board?** (a) the owning session + the user;
(b) (a) + any session linked on it (so workers draw their children);
(c) any session. Lean (b) — identity-scoped like every verb.

**Q13 — Linking at spawn.** (a) `sessions.spawn` accepts `link:
{elementId}` so binding is one accept; (b) spawn then `board.patch
link` — two calls, a crash between leaves an unlinked worker. Lean (b)
for S0, (a) when the gap bites.

**Q14 — Boards per session.** (a) exactly one (`clear` to start over);
(b) many, a `+`. Lean (a) — Brian: "does not matter".

## 13. S0 under the primitives

State document `board` arm on conversation sessions + hostile decoder +
bounds; `board.patch` in the catalogue (procedures, remote-routing,
channel client, wire-contracts); `BoardCanvas` on the stage beside the
chat (Q2a split) drawing notes/edges with layered auto-layout and, for
linked elements, the kit `SessionCard`. Agent draws via `tend board.patch`.
Read-only for the user in S0; S1 = the pen (dispatch), S2 = focus fold +
mail, S3 = link + live cards, S4 = worker-drawn children.

## 14. Round 3 (Brian): the old board-api is NOT the model

"Handwriting is a renderer voice over structured components" had a lot
of issues and was dropped for them. Think closer to today's simpler
primitive — "just drawing" (`draw` = data Tend transports and never
reads). §11's Board type (notes/groups/edges/auto-layout) is a widget
vocabulary again, only smaller. Rejected.

## 15. Just drawing: the board holds geometry

A whiteboard in the plain sense. Shapes at positions, nothing else:

```ts
type Shape =
  | { id; kind: "rect" | "ellipse"; x; y; w; h; text?: string }
  | { id; kind: "text"; x; y; text: string }
  | { id; kind: "arrow"; from: Point | ShapeId; to: Point | ShapeId; text?: string }
  | { id; kind: "path"; points: Point[] }             // freehand, the human's pen
type Board = { shapes: Shape[]; selection?: ShapeId[] }
```

A rectangle is a rectangle. Tend renders geometry (one SVG, pan/zoom);
it has no notion of note, group, node, step, worker. Nesting is spatial
(a box drawn around boxes). "Zoom into a section" is literally the
camera. No layout engine in Tend: what is stored is where it is.

**The one crossing stays:** any shape may carry `link: {session}`. A
linked shape is painted with that session's live facts — the same
status dot/word/hand line the card shows — *inside the geometry the
author drew*. Start/finish/spawn reach the board as repaint, never as
events Tend acts on.

**Shared selection is the focus.** `selection` is board state both
hands can set (the user by clicking, the agent by op). "Let's spec this
part" = the user selects the region; the agent reads the board and the
selection. Geometry-level, not semantic.

**One verb `board.patch {ops}`** over shapes: add / set / remove /
select / link / unlink / clear. Both hands, same ops.

Why this avoids the old failure class: no component behaviors (no ask,
attention, collapse, chips) for Tend to own; no closed vocabulary to
extend when a use case needs a new widget; nothing to lay out. The
vocabulary is the SVG's — it does not grow.

Cost moved, not removed: **the agent must place things.** Mitigations
that stay outside the store: (i) the tool sugar accepts relative
placement (`below: id`, `rightOf: id`) and resolves to coordinates
before the op; (ii) the agent may hand mermaid/dot to the sugar and get
laid-out shapes back — the store only ever sees geometry; (iii) the
human moves what the agent placed badly, and moved is stored.

## 16. Questions round 4

**Q15 — Does this match the issues you remember from the old board
api?** Name the top ones; I want the new shape checked against them,
not against my guess of them.

**Q16 — Text.** (a) text is a shape and a rect's label — plain strings,
Tend renders them as text; (b) markdown inside shapes. Lean (a) for the
store, with the renderer allowed to render markdown *as text styling*
later — never as structure Tend reads.

**Q17 — Where does placement sugar live?** (a) the `tend` CLI / the pi
tool (agent-side, before the op is sent); (b) the daemon resolves
`below:` in the op. Lean (a): the daemon only ever stores geometry.

**Q18 — Freehand paths in v1?** (a) yes, it is the human's pen and a
cheap SVG polyline; (b) later. Lean (a).

## 17. Round 4 rulings (Brian) — SETTLED

Q15: the old API's flaw was semantics — a set component API limits what
both hands can draw and hangs a semantic layer on each part; a super
simple primitive scales because semantics *arise* from it. Q16 (a) plain
text. Q17 (a) sugar in the CLI/tool. Q18 (a) freehand in v1.
Unanswered, leans taken: Q12 (b) owner + user + linked sessions may
draw; Q13 (b) link is an op after spawn; Q14 (a) one board per
conversation, `clear` to start over.

## 18. Slice ladder (value first)

S0 — **the agent whiteboards back.** `board` arm on conversation
sessions (state-document: type, hostile decoder, bounds like mail,
revision; snapshot-merge; wire summary), `board.patch` in the catalogue
(tend/index.ts descriptor → procedures → remote-routing forward →
daemon-channel-client → ui client ports → wire-contracts pin),
`BoardCanvas` (SVG, pan/zoom, click-select → `select` op) on the stage
beside the chat. Stage splits when the board has shapes or the user
opens it; empty + unopened = the chat as today (D10 intact).
The agent draws through the existing one tool. You talk, it draws.
S1 — **the human's pen.** rect / ellipse / text / arrow / path, move,
resize, edit text, delete → the same ops via dispatch. Whiteboarding
proper.
S2 — **link.** `link`/`unlink` ops; a linked shape paints the session's
facts inside its geometry; scope rule Q12b. The workflow becomes
visible as it runs; workers draw their children.
S3 — **placement sugar** in the CLI tool: `below`/`rightOf`, mermaid →
laid-out shapes. Pull earlier if S0 shows agents place badly.

## 19. Round 5 (Brian)

Q12 (b). Q13: a plan links to a worker that has not spawned yet —
either an explicit "represents a worker that will exist" or (b).
Q14: multiple boards per conversation, needed immediately, if simple.

**Q13 answer (lean, awaiting Brian): (a)+(b), and NO "future worker"
marker.** A marker is semantics — Tend would know a rect stands for a
worker-to-be. The drawing already says it: the rect's text reads
"worker: parser". What makes "link to a worker that does not exist yet"
work is spawn-time linking: `sessions.spawn {…, link: {session?, board,
shape}}` writes the session AND the link in one accept (one writer, one
update function), so the shape gains its session the instant it exists
— nothing in between. `link` as a patch op stays for sessions that
already exist. A link whose session is later archived/killed dangles:
the geometry survives, the facts it painted are simply absent. Spawn
with a link requires the caller to be allowed to draw on that board
(Q12b) — one check, same rule.

**Q14 answer: simple.** `boards: Record<BoardId, Board>` on the session
instead of one; every op is addressed `{session?, board, ops}` (session
defaults to the caller's own — a linked worker names its parent's).
Patching an unknown board id creates it (no separate create verb);
`name` is plain text set by a `rename` op; a `drop` op deletes; bounds
per board plus a cap on boards per session. The canvas gets a board
strip (the workspace-tab-picker classes) to switch. Cost: one map key
threaded through S0 — cheaper now than retrofitted.

## 20. S0+S1 shipped 2026-08-27 (installed 0.1.39); Brian's live review → S1.1 fix pass
(first-shape placement bug, optimistic shapes, draggable split, Excalidraw zoom +
tools + hotkeys incl. hand/diamond/line/eraser/undo, tooltips, selection bar,
two-press board delete).

## 21. How the agent sees the board (ruled 2026-08-27)
Fact: until now the agent could not read the board at all (catalogue had only
`board.patch`).
Q19 **yes**: `board.read` — a catalogue READ (geometry + selection, `since`).
Q20 **(b)**: the composer attaches the DELTA since the agent last saw the board
+ the current selection to each user message; transport, never interpretation.
Q21 **optional image**, governed by a Tend SKILL for the board: the skill tells
the agent what the board is and how it works; token-safe reads first; the image
only at key steps (before a big decision, when the text form is not clear
enough) or when the user asks in plain text.
Q22 fine for now (mid-turn patches wait for the next turn).

## 22. Q23 undo/redo (ruled 2026-08-27): (b) a `replace {shape}` op — whole shape,
in place, same id, z-order kept — is the inverse of any edit; undo/redo is a
client-side history of inverse ops for the user's own patches. `add` gains an
optional `at` (index) so undoing a remove restores z-order. S1.3, after S1.2.

## 23. S2 rulings (2026-08-27): Q24 (b) Link button on the selection island →
picker of sessions. Q25 (b) a GLANCE inside the linked shape — alive dot +
status word + the agent's hand line, NO mail count; click opens the session.
Q26 spawn-from-shape DEFERRED (spawn-time link stays daemon-only, no UI).
Q27 (a) gone session → last name greyed + "gone", link stays until unlinked.

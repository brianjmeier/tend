# Session-owned contexts: a workflow is contexts a Worker writes and owns

Status: proposed — the verbs `tend.contexts.host` and `tend.contexts.release`
await Brian's explicit approval (backlog/workflow-visualization/spec.md: every
new SDK verb is presented before it ships).

A Worker asked to run a task in stages had two tools: draw boxes on its board
and link a box to a session. The arrows meant nothing — the agent orchestrated
everything and the diagram was decoration. Brian's brief (2026-09-16): let an
agent create the contexts a workflow needs, each stage a context, link them to
the board so progress and inspection are real, and keep those contexts
ephemeral and the Worker's own unless he promotes one.

The governing boundary already stood (backlog/workflow-visualization): Tend has
no workflow, run or stage entity; a workflow is a group of ordinary contexts
and the tools that move or spawn sessions. This record keeps it.

## Decision

1. **A node is an ordinary context.** The same `defineContext`, the same
   build, activation, handle, actions and draw. What differs is how it is
   activated and who it belongs to: `tend.contexts.host({ directory,
   owner: { session, contextId }, expectedContextId })`, trusted context code
   only, hosts a tree from a directory outside the contexts root, with no
   publication journal, no pin, no view build; it lives until
   `tend.contexts.release({ contextId })` from the same context or its owner
   leaves the document. The state document gains one generic fact,
   `ownerSessionId?: string` on a context record — the sibling of `parentId`.
   There is no `ephemeral` flag and no workflow vocabulary in Tend;
   "ephemeral" is what a session-owned context is.

2. **It lives and dies with its owner.** When the owner session leaves the
   document the context is retired; a durable record re-activates it at boot,
   inside the discovery pass and before the boot revive sweep, so a revived
   Worker finds its nodes (the general problem is CS-10). Workers spawned
   into a node are background sub-workers of the owner; the owner's
   `stopTree` and dismissal reach them through the `lifecycleOwner` they
   already carry.

3. **An owned context's reach is a Worker's reach.** Its handle refuses
   `contexts.*` (depth one), `sessions.spawn` (no session without a roster)
   and a declared `loop` (no timer without a session behind it); `all`
   actions are served as `context`. The only new authority path is
   `requireOwnership` widened for `move`, which is CAS-committed; kill and
   archive act before they commit and stay as they were.

4. **Placement follows the catalogue.** A moved session's tools are its
   current context's, so `leave`, `next` and `report` live on the node
   through a copied kit; Workers keeps `define`, `lock`, `enter`, `promote`.
   `enter` and `next` answer the prompt, model and thinking level in their
   result — mail lands after the turn — and `leave` restores the model the
   session entered with.

5. **Shapes link sessions; edges are traversals.** Workers writes a node
   shape's link and colour from its record only; one arrow per ordered pair,
   ever, `green` when taken, `amber` when Workers drew it for a move nobody
   drew (`went`, `spawned`). It never writes text Brian typed, positions or
   sizes. A node's title is the shape's text.

6. **Promotion is the one press.** `promote` opens a confirm ask; on Brian's
   answer `landPromotion` re-checks the ask, the node and the tree's digest,
   then `tend.contexts.load` create publishes it into the permanent root with
   a view, its sessions move, and it is detached — an ordinary context. The
   autonomy ruling holds everywhere else: creating, locking and moving through
   nodes ask nobody.

## Alternatives considered

- **Nodes as data inside one context** (Fable's first pick): no daemon
  change, trivial teardown; but no per-node tools, model or arrival, nothing
  to promote, and it contradicts "a group of ordinary contexts". Ruled out.
- **A "context program" outside `defineContext`**: smaller trees, but two
  primitives to keep aligned and promotion as translation. Ruled out.
- **A shape linking a context** (`link: { context }`): a meaningful empty
  node; costs a second link kind through decoder, glance and spawn-link
  validation. The empty node is coloured from the record instead.
- **Gone on restart**: simplest; but a revived Worker wakes into a world whose
  nodes vanished. One record and one ordering buy re-activation.
- **A context board** instead of the Worker's: outlives the Worker, but moves
  the drawing away from where the two talk.
- **Loops in nodes**: deferred; its own approval. A release verb was first
  deferred on the same ground — an empty owned context costs nothing until
  its owner dies — and then admitted so a re-`define` and a promotion leave
  no standing copy behind.
- **A press on creation**: the 2026-09-16 ADR put the press on replacing a
  permanent context because the code runs with the person's authority. An
  owned context's reach is narrowed to what a Worker already has; the press
  stays on promotion.

## Consequences

- The sidebar nests an owned context under its owner's row and never lists
  it as a section; the palette lists it as `<owner> › <title>`; a linked
  shape's glance prints the owned context's title beside the state word.
- The snapshot merge admits a remote context that carries an owner on the
  same snapshot even before a session enters it, at all three sites that
  today require `declared || sessions > 0`.
- `arrival` cannot be relied on for a mover's first instruction; results
  carry it. Sub-workers get the prompt as their brief.
- Open after review: whether refusing `loop`/`spawn` is the whole boundary
  for code running in the daemon's process; the trust `speaksFor` places in
  a remote snapshot's owner claim; `dismiss` in a node being two commits; an
  owner killed while standing in a node leaves it `context-unavailable`.

## Amendment 2026-09-30: nodes run their owner's programs; the verbs are the owner's

Brian's rebuild of Workers' workflows
(`backlog/workflow-visualization/building-blocks.md`) keeps decisions 1–3 and
changes 4 and 5.

- **An owned station runs its owner's machine and programs.** The hosting
  station's id, already in `owned-stations-v1.json`, is kept beside the owner
  session. The declared facts, the agent program, the program catalogue and
  its read scope answer from that station (`runsOn` in
  `station-hosting.ts`). An owned activation prepares no model catalog and
  runs no program check of its own, and its station record publishes its
  owner's agent. A node tree still writes its machine explicitly, as every
  station does, and hosting refuses one that differs from its owner's
  (transport, host, terminal). A Claude Code, Codex or OpenCode session in a
  node revives as the owner taught it.
- **Decision 4 is superseded.** No kit is copied into a node. A node's tree
  grants its sessions the owner's `next`, `leave` and `delegate`, which are
  `access: "all"`, so a moved session's catalogue still reaches them. The
  orchestrator stays in its own station and never stands in a node, so the
  owner door on `move` covers every hop.
- **Decision 5, amended.** A node's box links the first Worker standing in
  it, else the last who stood there; every other Worker who stood there is a
  chip — a small box the owner adds and links — under it. A linked card
  prints the program face (mark, model, effort) on its state row. There is
  still no link to a station.
- **Decision 6 (promotion) is not rebuilt yet.**

## Amendment 2026-10-02: the host reaches the sessions standing in its nodes

A Worker moved into a node left Workers' `ctx.sessions`, so its roster read a
running Worker as gone, and Workers brought a node's sessions home before it
could archive them. Brian's ruling: a Worker's state is its state wherever it
stands. A station now reaches the sessions standing in a station one of its
own sessions owns — the owner door `move` already had, widened to every
ownership check (`requireOwnership`), and those sessions are part of its
`ctx.sessions`. The node never reaches its owner. Archive runs the session's
lifecycle owner's hook as before, so Workers' cleanup still runs for a Worker
archived in a node.

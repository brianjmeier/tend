# WC-09 — A Worker standing in a workflow node is away, not departed: sub-workers keep their supervisor and their node

ID: WC-09
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-18
Blocked by: none
Spec: [Workers collaboration](../spec.md), [Session-owned contexts ADR](../../../docs/adr/2026-09-17-session-owned-contexts.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Brian asked a background Worker (depth 1, `sess-95faf4f7-9b5b`, the THE-5220
OAuth-MCP build under his README-walkthrough frontline) to run the rest of its
task "in a workflow". The Worker did what the skill says: drew four boxes on
its board, `define`d them (workflow `ce630267`, nodes `core`, `guidance`,
`oauth-tests`, `mcp-tests`), `lock`ed, `enter { node: "core" }`ed itself, and
from inside `core` called `delegate { node, … }` three times (16:50:01,
16:50:18, 16:50:40 Z), then `leave`d home at 16:50:53 Z. Brian saw the Worker
"sort of disappear for a second", saw a sub-worker's messages go missing, and
a frame that never cleared (that frame is WC-10).

What happened, from the roster (`~/.local/state/tend/workers/roster.json` on
dev-brian), the three sub-workers' session files and the code:

1. **A node stay reads as departure.** `reconciledEntries`
   (`lib/worker-delegation.ts`) repairs the roster against `ctx.sessions` —
   the sessions *standing in Workers*. A session that `enter`ed a node is in
   the node's context, so its entry is stamped `departed: true` and its card
   turns `gone`. That is the owner "disappearing" while it stood in `core`
   (16:48:06–16:50:53 Z).
2. **The owner's absence orphans its sub-workers.** The same pass drops the
   supervisor of every non-departed entry whose supervisor is not live:
   `supervisor: null`, `root` kept only while the tree's head is live. A
   sub-worker delegated from inside a node is a pending launch (no session
   yet) or a freshly spawned session still in Workers for a tick — neither is
   `departed`, so the 30-second loop tick or an arrival's reconcile in that
   window orphans it for good; `reconciledEntries` never re-links a relation
   it dropped. Slot `2db6d5db` (oauth-tests, `sess-e0ae630f-b3ea`) lost its
   supervisor this way and stands in Workers today as a depth-0 background
   Worker with `supervisor: null`. Its siblings survived only by luck:
   `7705437a` and `4cedb24a` were spawned and moved into their nodes within
   ten seconds (the node prompt reached `4cedb24a` at 16:50:51 Z), so they
   were already `departed` — and the departed are skipped by the orphaning
   rule.
3. **An orphan never enters its node and never reports through the roster.**
   `enterArrivals` (`lib/workflow-actions.ts`) skips an entry with
   `supervisor === null`, so `2db6d5db` did its goal in Workers, outside the
   workflow, with no `report` verb; `scanRests`/`mailCompletions` skip
   `supervisor === null`, so the roster never mailed its completion; the
   owner's `inspect` at 16:59:39 Z showed it `supervisor: null, depth: 0` and
   its `archive` at 17:00:24 Z was refused ("A supervisor may control only its
   own direct background child"). The owner read that as "rested without a
   formal report". The only result mail that reached the owner was the one
   the sub-worker sent itself because its goal text told it to. Those are the
   messages that "got lost".
4. **A sub-worker standing in a node is invisible to the roster too.** While
   in its node it is `departed`: `scanRests` never notices its rest, its
   completion is never mailed, the archive verb has to bring it home first
   (`workflows.comeHome`) before it may archive. The node kit's `report`
   covers the report; nothing covers the rest.

None of this is specific to depth. A frontline owner entering a node with
sub-workers still landing loses them the same way (and, since the head is
then not live, each becomes its own root). The code otherwise intends any
Worker standing in Workers to own a workflow — `ownerOf` has no role or depth
rule, `lock` hosts the nodes under `{ session: owner, contextId }`, and the ADR
names "Workers spawned into a node" as "background sub-workers of the owner".
The break is one definition: **the roster equates "not in Workers' sessions"
with "left this context", and a workflow node is a place this context's
Workers go on purpose.**

## Outcome

1. **Away, not departed.** The roster knows which of its sessions stand in a
   workflow node — the workflow records already say (`records.all()` →
   `node.occupants`, `standingIn`) — and `reconciledEntries` treats them as
   present: a live set of `ctx.sessions ∪ standing-in-a-node`. An entry
   standing in a node keeps `departed` off, keeps its supervisor, keeps its
   root, and its sub-workers keep theirs.
2. **A node stay shows as one.** The card and the group say where the Worker
   is (`in oauth-tests`), not `gone`; the tree keeps its shape while the owner
   is in a node.
3. **Rest and completion see through the node.** `scanRests` and
   `mailCompletions` read the node-standing session's glance the way they
   read a Workers one (the `Seen` map includes it), so a sub-worker that rests
   inside its node is mailed to its supervisor as it would be at home. Mail
   already crosses contexts (`sessions.send` is queue; only steer is a
   context's own).
4. **The lost relation is repaired once.** For the roster on dev-brian:
   `2db6d5db` gets its supervisor back only if Brian says so; the ticket's
   change makes new losses impossible, it does not rewrite history.

## Shape

- `lib/worker-delegation.ts`: `reconcileOnce` builds `live` from
  `ctx.sessions` plus the sessions `workflows.standingUnder`/`records.all()`
  name as occupants of a running node whose owner is a roster session;
  `reconciledEntries(entries, sessions, away)` marks `away: { node }` instead
  of `departed`, and the supervisor-null rule uses the widened live set.
  `Seen` carries the node-standing sessions' glances (they are in the same
  daemon's document; `ctx.sessions` is one context's slice — a
  `sessions.glance`/board read for named ids, or the node contexts' sessions
  from the owner's record).
- `contexts/workers/presentation.ts`, `view-model-rows.ts`: a state word for
  `away` (`in <node>`), grouped like `running`.
- `lib/workflow-actions.ts`: `enterArrivals` unchanged — it already keys on the
  supervisor, which now survives.
- Tests: `worker-delegation.test.ts` — a supervisor in a node keeps its
  sub-workers through a reconcile; a pending launch under an away supervisor
  is not orphaned; a sub-worker resting in a node is mailed; the departed
  rule still fires for a session gone from every context.

## Acceptance criteria

- [ ] A Worker that `enter`s a node and `delegate`s from inside it, with the
  loop ticking between the two, comes home to sub-workers whose `supervisor`
  is still its session id and whose `depth` is its plus one.
- [ ] A sub-worker delegated with `node` is entered into that node even when
  the owner is in a node when it lands.
- [ ] While the owner stands in a node its card says so and its sub-workers
  still hang under it; nothing on the board says `gone` for a session the
  daemon's document still holds.
- [ ] A sub-worker resting inside its node mails its completion to the
  supervisor; the supervisor's `archive` of it succeeds without a manual
  `leave`.
- [ ] A session archived or killed while in a node still reads `departed`/
  `archived`, never `away`.

## Open questions

- Whether `Seen` should be fed by the daemon (a `sessions.glance` over named
  ids, or the owned contexts' sessions on the owner's `ctx`) rather than by
  the workflow record's `occupants`, which is the kit's word and can lag a
  move by a tick.
- Whether a Worker standing in a node should still count toward `depthLimit`
  and `clearSettled`'s "settled tree" — today it does not, because it is
  `departed`.

## Guidance (item B of Brian's report)

The same session showed the second confusion Brian named: asked for a
workflow, the Worker drew a status board — sentence labels with a commit and
"(me)" in them (`Core build (me) — oauth.ts, mcp-client.ts, resolve.ts, tool
wiring ✓ pushed cf6d5dd`), a box for work already finished, an `integrate`
box it then removed — and `define`d nodes over it, so the node titles became
those sentences. The skill's "Draw first" is right (a workflow *is* drawn,
then defined; `define` takes the boxes' ids), but nothing in either skill
said that a workflow drawing is a drawing of stages left to do, not of status.
The wording fix ships with this ticket's PR
(`contexts/workers/workflow-guidance.ts` step 1, and one line in
`board-guidance.ts` pointing a stage drawing at the workflows skill).

## Comments

2026-09-18 — Opened from the live incident on Brian's setup (dev-brian hosts
Workers and the sessions; the Mac is the owner). Evidence: roster entries
`909f1c93` (the owner), `7705437a`, `2db6d5db`, `4cedb24a`; session files
`sess-95faf4f7-9b5b.jsonl`, `sess-c9dfe321-56cb.jsonl` under
`~/.local/share/dev.michiadas.tend/state/conversations/`; the owner's board
`the5220-flags` in the archived record. The sticky
`arrival-failing — Worker naming failed …` frame is WC-10.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#40 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Roster/reconcile logic with real concurrency ordering (tick timing between enter/delegate/leave) across worker-delegation and workflow-actions — exactly the failure-prone, ambiguous concurrency work the rubric assigns to opus.

Out of date:

- Confirmed still open: examples/contexts/brian/lib/worker-projection.ts's WorkerState union (line 26) has no 'away' state, only running/resting/returned/pending/failed/departed/archived, and its supervisor-null orphaning logic (lines ~194-200) is unchanged from the description in the ticket. Only a docs/guidance commit landed (30d3d50c, 7e763291/f65466ee) — the workflow-guidance wording fix (item B) shipped, but the roster reconcile fix (item 1-4 of Outcome) has not.

Needs Brian:

- Whether `Seen` should be fed by the daemon (a sessions.glance over named ids) or by the workflow record's own occupants list — an architectural call the ticket leaves open; an agent can prototype both and present the tradeoff.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

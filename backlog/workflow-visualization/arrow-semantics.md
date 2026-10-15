# Arrows that mean something, and monitors that act

Status: built 2026-10-09 on `claude/workflow-monitors-feature-05536f`; adversarially reviewed,
simplified, second-round rulings applied. Paths are relative to
`examples/stations/brian/` unless they start with `packages/` or `apps/`.

## Why

The pred-eng follow-ups orchestrator (2026-10-09) had to start THE-5844 once
THE-5843 was done. Workers had no way to say that, so it wrote a monitor that
mailed itself, then had to wake, remember the brief and `delegate` by hand.
The waiting work lived only in its head: invisible on the board, lost if the
orchestrator compacted badly.

## Rulings (Brian, 2026-10-09)

- Every arrow — between stage boxes **and** between task cards — has a kind:
  `move` (the same Worker goes on, same conversation and checkout) or
  `spawn` (a new Worker starts there, handed the first one's output).
- A dependent task waits for its upstream to be **done, not merged**;
  stacking is fine.
- When what it waits on fails, the waiting task **holds** and the
  orchestrator is mailed.
- After a spawn arrow between stages, the Worker that took it **stays in its node**.
- Monitors that run an action are wanted on their own; firing is
  configurable; any action the owner may call.
- Build order: monitors → stage arrows → tasks.

## Shared groundwork (lands with slice 2)

- **One serialized writer for workflow records.** `records.update` is an
  unlocked read-modify-write today (`workflow-record.ts:138`), and `next`,
  `leave`, `settle` and the new verbs all write the same file. Add
  `records.mutate(owner, change)` behind a per-owner lock (the roster's
  `mutate` discipline) and route every write through it.
- **Versions never delete forward.** `decodeRecord` returns `null` on any
  other version and `all()` then deletes the record (`workflow-record.ts:107`,
  `:148`). Change `decodeRecord` to upgrade v2 → v3 in place (every edge
  `kind: "move"`, `tasks: []`). `all()` deletes only versions *older* than
  v2, and a newer version reads as "leave alone" (a `tend rollback` keeps
  the records).

## Slice 1 — monitors that act

### Behaviour (as built, after the 2026-10-09 simplify ruling)

`addMonitor` takes three required fields in place of `notify` — *when* a run
matters, whether it matters only *once*, and *what* follows:

```ts
when: "change" | "turns-alert" | "every-alert" | "never"
once: boolean
then: { kind: "mail" } | { kind: "act"; action: string; input: string /* JSON object */ }
```

- One trigger rule (`isTriggered`) serves both effects. `turns-alert` fires
  on each **transition into** `alert`, never on every 30-second run while it
  stays alert; the first loop run counts as a turn. `every-alert` fires on
  every alert run; `change` on any status change; `never` never fires (a
  Worker is not parked waiting on it).
- `once`: before acting, the runner writes `act: { state: "acting", at }`
  and `enabled: false` in one patch, then invokes and records
  `act: { state: "acted", at, outcome, summary }`. A restart that finds
  `acting` mails the owner "may not have run" and never retries — at most once.
- A refused action records the refusal, pauses the monitor and mails the owner.
- The add-time dry run never acts. If it already reports `alert`, the add
  answers `wouldAct: true` and the first loop run that alerts acts.
- At add time the monitor asks the daemon `tend.actions.check({ as, operation, input })`
  — the same admission `invoke` uses, as a dry run that never runs or
  journals — so a missing grant, a person-only action or a `confirm` action
  refuses the add. No local copy of the rule.
- Old records decode to what they meant: `notify: change` → `when: change`,
  `alert` → `every-alert`, `never` → `never` (all `once: false`, mail);
  an old act `fires: once` → `turns-alert` + `once`, `on-each-alert` →
  `turns-alert`.

### Calling an action as the owner — core verb (ruled: option A)

Station code cannot invoke an action today. "Any action the owner may call"
includes the backlog and prs actions that Workers grants to its Workers
(`lib/worker-capabilities.ts`).

- `tend.actions.invoke({ as, operation, input })`,
  admitted as if session `as` had called it:
  - `as` must be a session this station holds **right now**: a Workers-owned
    session, including one standing in a station Workers owns.
  - The call goes through `admitGrantedCall` with issuer = the station `as`
    stands in now. It must not take the forwarded path that skips admission
    (`station-hosting.ts:1145`).
  - Actions on a remote station are refused. The call is journaled with
    `via: { stationId, kind: "on-behalf" }`.
  - When the owner stands somewhere else (parked in PRs, say), the call
    refuses and the monitor pauses with that reason.
  - Files: daemon admission in `apps/daemon/src/stations/station-hosting.ts`,
    SDK type in `packages/tend/src/handle.ts`, and an SDK doc.
- An ADR records the verb (beside ADR 2026-10-01, one action seam); the
  Workers-only alternative was rejected because it cannot reach backlog/prs
  actions and skips admission and the call journal.

### Files

- `lib/worker-monitors.ts`: `MonitorWhen`, `MonitorThen`, `once`, `act`; the
  decoder reads both older shapes.
- `monitors/monitor-actions.ts`: validates `when`/`once`/`then`; asks
  `tend.actions.check` for an act monitor.
- `monitors/monitor-runner.ts`: an injected `invoke(owner, operation, input)`
  port (`invokerFor(tend)`), so tests use a recording fake; one `isTriggered`.
- `action-inputs.ts`, `monitor-guidance.ts`, `docs/worker-monitors.md`,
  `supervisor-mail.ts`. `watchSlack` passes `when: "every-alert"`, `once: false`,
  `then: { kind: "mail" }`.
- `tend.actions.check` lives beside `invoke` (daemon `station-hosting.ts`,
  SDK `handle.ts`); both are gated off for session-owned stations;
  ADR `docs/adr/2026-10-09-act-for-a-held-session.md` covers both.
- Tests: `once` acts once and survives a crash between acting and recording;
  `turns-alert` acts on alert → ok → alert, not alert → alert; a refusal
  pauses; a dry-run alert does not act; `check` refusals refuse the add;
  old records decode.

## Slice 2 — stage arrows have a kind

### Behaviour

- `WorkflowEdge.kind: "move" | "spawn"` (required). `defineWorkflow.edges`
  lists **every** arrow drawn between two node boxes, each with a `kind` and
  an optional `handoff`. An unlisted drawn arrow refuses the define and names it.
- `next` to a node with no edge is refused ("draw an arrow and define it").
  Today `withTaken` invents a `drawn: "workers"` edge (`workflow-record.ts:102`);
  that path goes, so every edge has a kind.
- `next` on a `move` edge: today's behaviour.
- `next` on a `spawn` edge:
  - A new background sub-Worker of the **orchestrator** starts in `to` (origin
    `{ kind: "session", sessionId: owner }`), on that node's program, model
    and effort, carrying the arrow's handoff.
  - `enqueue` gets a deterministic `requestId` (`spawn:<owner>:<from>:<to>:<caller>:<stay enteredAt>`).
    `enqueue` already dedupes on it (`worker-launch.ts:242`), so a retried
    `next` cannot spawn twice.
  - Only then is the caller's stay marked `spawned: <slot>`. The stay stays
    **open**, so occupancy, dropping the node and archiving still see the
    Worker. `nodeState` counts a spawned stay as done (green).
  - The caller is answered `{ spawned, node }` and told to end its turn.
- `defineWorkflow` refuses to drop a node that holds a spawned stay, as it
  does for any occupant today.
- The board writes the kind as the arrow's `text`. Workers owns that label,
  and a hand edit is overwritten on the next draw (2026-10-01 widget ruling).

### Files

- `workflows/workflow-record.ts`:
  - `kind` on the edge, `spawned?` on `Stay`.
  - `records.mutate` and the version rules above.
  - `withTaken` stops inventing edges.
- `workflows/workflow-actions.ts`:
  - The `defineInput.edges` item gains `kind`, and `handoff` becomes optional.
  - `next` branches on the edge's kind.
  - `WorkflowIo.launch` is bound in `station.ts` to `workerController.enqueue`.
- `workflows/workflow-board.ts`: `edgeOps` sets the label.
- Tests:
  - define refuses an unlisted arrow;
  - a spawn starts a sub-Worker of the owner in `to` carrying the handoff, and
    the caller's stay stays open and green;
  - a retried spawn launches once;
  - a v2 record upgrades as move, and a v4 file is left alone.

## Slice 3 — tasks and arrows between them

### Behaviour

- The orchestrator draws one card per task and arrows between the cards,
  then calls `planTasks { tasks: [{ id, shape, goal, node }], arrows: [{ from, to, kind }] }`.
  The workflow must exist. Calling again replaces tasks that have not started.
- **Queued tasks stay off the roster.** A task waits on the workflow
  record; it launches with its node's program, model and effort **as they
  stand at release** (Brian, 2026-10-09), never a planning-time snapshot. A task with no incoming arrow starts at once
  (node delegation). One with incoming arrows waits on the record and shows
  as a muted card. No roster field, no launch-resume skip, and no orphan
  slot when the orchestrator goes.
- **Done / failed are written only by `leave`.** When the Worker of a started
  task calls `leave`, the task becomes `done`, or `failed` if the outcome
  starts with "failed".
  - Archive or removal (`comeHome` writes "came home to be archived",
    `removed` writes "archived") marks the task `failed`, never done.
  - Nothing is derived from stay outcomes.
- **Release**, in `settle` (now called with `ctx`), once every upstream task is done:
  - The task first records `releasing: { at, kind }` in one `records.mutate`.
    That step completes on the next tick if the daemon stops in between.
  - **`spawn`:** read the upstream Worker's current branch from its checkout
    (the git-status read the lead rows use). Require `origin/<branch>`; if it
    is missing, the task holds with "upstream branch not pushed".
    `enqueue` with `workspace: { mode: "isolated", repository, branch }`, the
    upstream outcome as handoff text, and `requestId: task:<owner>:<id>`
    (deduped). The node's model and effort are validated at release; if they are
    refused, the task holds with the reason.
  - **`move`** (at most one incoming): the upstream Worker must be live and
    resting.
    - **Busy:** the task waits.
    - **Archived or gone:** the task holds with "upstream Worker is gone"
      and its two ways out.
    - **Resting:** the Worker is moved into the task's node, the task
      points at that Worker, and the brief is mailed once (`releasing` makes
      the mail idempotent).
- **Any upstream failed:** the task holds, its card turns brick, and the
  orchestrator gets one mail with the ways out (`startTask`, `cancelTask`).
  - Both verbs take the record lock, so a cancel cannot race a release.
- **Card:** muted when queued, accent while working, green when done, brick
  when held or failed. The label's first line is the task title, and the
  card links the task's Worker once it has one.
- `removed(owner)` drops the record's queued tasks with it (nothing to
  clean elsewhere).

### Files

- `workflows/workflow-record.ts`:
  - `tasks: { id, shape, goal, node, state: "queued" | "releasing" | "started" | "done" | "failed" | "held", held?: reason, worker?: slot }[]`
  - `taskArrows: { from, to, kind, shape }[]`
- `workflows/workflow-actions.ts`:
  - new verbs `planTasks`, `startTask` and `cancelTask` (access
    `station`, owner only);
  - `leave` writes the task state;
  - `settle(tend, ctx)` gains `releaseTasks`.
- `workflows/workflow-board.ts`: `taskOps` for colour, link, arrow labels,
  and frame bounds that include the cards.
- `lib/worker-capabilities.ts`: the three verbs in `WORKERS_ACTIONS`.
- `station.ts`: the loop passes `ctx` to `workflows.settle`.
- Tests:
  - spawn release stacks on the upstream's pushed branch, and holds when it
    is unpushed;
  - move release moves the same session once, and waits while it is busy;
  - a task with two upstreams waits for both;
  - a failed upstream holds and mails once;
  - an archived upstream counts as failed;
  - a crash during `releasing` completes without a double launch or a second mail;
  - cancel racing a release.

## Rulings on the plan (Brian, 2026-10-09, second round)

- Slice 1 takes **option A**, the core verb `tend.actions.invoke`. It is an
  SDK change, so it needs an ADR beside ADR 2026-10-01 (one action seam).
- **No tasks.** The unit is a **task**: any piece of work, which may be part
  of a task or of nothing, and may run through two or more nodes. It has a
  goal and the node it starts in; it carries no tracker ref.
- A move release onto an archived or gone upstream Worker **holds the task**.

## Rulings during the build (Brian, 2026-10-09)

- `delegate { node }` from inside a node follows the arrows like `next`:
  no arrow → refused, `move` → refused (use `next`), `spawn` → allowed.
- A Worker archived before it lands stops and archives everything it
  started — launch, clone, task, pending children; deleting and `stopTree`
  do the same; a failed launch fails its task at once; a retry lands back in
  its node and takes its task back. Anything else is a leak.
- A departed Worker counts as gone for workflows (`isRetired`).
- Chips of Workers who stood in a stage stack under their own box and never
  overlap another shape on the board.


## Superseded drawing (Brian, 2026-10-15)

The semantics above stand: every arrow is `move` or `spawn`, typed handoffs,
a dependent task waits for done (not merged), and a failed or gone upstream
holds the task and mails the orchestrator. What changed is who draws.

- The orchestrator no longer draws boxes, arrows or cards. It gives
  `defineWorkflow` nodes and edges and `planTasks` tasks with `after: [{ task,
  kind }]`; Workers draws them on the orchestrator's board as its delegate,
  marking its shapes `drawnBy`. "An unlisted drawn arrow refuses the define"
  and "draw one card per task" are gone.
- Stage edges may start at `"orchestrator"`, the root. That edge always
  spawns and is the only way in from Workers: `delegate { node }`, `enter` and
  a task that waits on nothing need it.
- A task is a label on its Worker's chip, not a card; task arrows run chip to
  chip.

See `building-blocks.md` §8 and
`examples/stations/brian/stations/workers/workflows/README.md`.

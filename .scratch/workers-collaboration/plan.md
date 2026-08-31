> **STATUS: BUILD COMPLETE — 2026-08-13.** Every arc in this plan is
> implemented, reviewed, and committed on local main (`44f59213`; UI merge
> `00d44c2d`). UI work was descoped mid-build (Brian builds it; see the
> superseding `docs/ui-reimagine.md` + `docs/ui-reimagine-handoff.md`).
> The manual live acceptance became the `tend/acceptance/` integration
> suite; only the residual live checklist (brian-setup
> `tend/docs/live-acceptance.md` P1–P3 + L1–L4) and the Codex review
> remain. Do NOT re-implement anything here; this file is now history.

# Workers collaboration and reactive contexts

## Implementation handoff — read this first

This file is the complete builder brief. Brian will give it directly to one
Claude Code session. That session owns the implementation from the law
amendment through live acceptance. Do not require a separate Fable plan,
ticketing pass, or multi-model workflow before starting. Codex reviews the
finished work afterward.

### Objective

Build the approved Tend collaboration model end to end:

- contexts reactively discover and draw work without starting it;
- explicit user actions start planning, reviewing, or babysitting;
- visible frontline/background Workers replace hidden Pi subagents in Tend
  mode;
- Workers can delegate, inspect, message, wait for, and supervise one another;
- all UI and agent affordances use the same Tend SDK capabilities and core
  implementations;
- Worker archive/kill reclaims its Tend-managed isolated shallow clone;
- supervisor archive/kill cascades through supervised background descendants;
- native Pi/Beehive behavior remains available and unchanged; and
- the Workers UI makes the collaboration graph legible without hiding any
  session.

### Read order and source of truth

1. Read this entire file before editing.
2. Read `tend/docs/rebuild-plan.md`; it is current law until Arc D amends it.
3. Read `tend/docs/architecture.md` and
   `tend/docs/devbox-tend-cutover.md` for current seams and operating history.
4. Use `tend/.scratch/rebuild/progress.md` as evidence/history, not as a second
   specification. Update it after every completed arc.
5. Inspect the current code and tests before relying on line numbers or prior
   reports. Where prose conflicts, this plan's approved decisions win; where
   this plan is silent, preserve current behavior and choose the simplest deep
   implementation.

The old private Fable reports are background only. The builder does not need
them to implement this file.

### Repositories and safety boundary

- Tend core, UI, shipped contexts, and website:
  `/Users/brianmeier/dev/michiadas/tend`
- Brian's personal Pi/Tend source lives on `dev-brian` in
  `ai-sharing/brian-setup`. Verify the absolute remote path before editing.
- Beehive and every Beehive comb are strictly read-only. Do not delete, move,
  rewrite, or make Tend depend on them.
- Do not overwrite `~/.config/tend/` while building. Change version-controlled
  source first and use the existing bootstrap/install ritual only after all
  source gates pass.
- Do not alter the user's global Zellij/tmux installation or configuration.
  Tend owns only its private terminal namespaces.
- Do not push. Do not commit until Brian requests it after review.

The monorepo worktree is dirty and unrelated changes belong to Brian. At this
handoff, relevant existing Tend changes include context discovery, SSH attach,
Pi action-surface refresh, progress documentation, and an intentionally RED
`tend/src/daemon-sidecar.test.ts` from the separate paused SIGTERM-shutdown
goal. Preserve them. Do not fold that SIGTERM fix into this feature or make the
RED test disappear. Inspect `git status` and diffs before every arc.

### Binding product and interface decisions

- `actions` replaces the public context `commands` concept end to end. There
  is no permanent alias. Stale copied contexts get one targeted migration
  error.
- An action's authenticated caller is user or agent session. Context origin is
  a separate provenance fact.
- Plan/Review/Babysit approval actions are user-only. Workers `delegate` is
  agent-callable.
- Agent mail may address any session on the same daemon; an agent reads only
  its own inbox.
- Background completion is report -> natural rest -> explicit Dismiss. There
  is no timed auto-archive initially.
- Supervisor archive/kill cancels and archives supervised background
  descendants. Frontline Workers are peers and are never swept by ancestry.
- There is no hard Worker-count cap.
- Workspace choice is only `shared` or
  `isolated { repository?, branch? }`. Do not add a `lifetime` option.
- Shared paths are never deleted. A Tend-managed isolated shallow clone lives
  through rest/restart and is deleted by archive/kill. Restore reprovisions it
  before revive.
- Worker role, hierarchy, roster, workspace policy, and specialist behavior
  stay in Brian's user-owned context/config source—not Tend core and not a
  generic metadata bag.
- UI, context code, direct API callers, and authorized agents project one SDK
  and reach the same verb implementation. Do not add caller-specific archive,
  kill, restore, or cleanup paths.
- The remaining defaults in §11 are approved unless implementation proves one
  would require a different public interface. Stop and ask Brian before any
  public-interface departure; decide ordinary implementation details yourself.

### Implementation method

Use the arcs in §9 in dependency order. Keep one primary builder context rather
than handing every arc to another agent. For each arc:

1. restate its behavioral acceptance criteria and affected seam;
2. add the smallest behavior-first failing test;
3. implement the vertical behavior through every affected layer;
4. run focused tests, relevant type/build gates, then the full applicable
   suite;
5. perform a concrete reuse/quality/efficiency simplification pass without
   changing approved behavior or interfaces;
6. review the arc against this file and the rebuild law, fix findings, and run
   the gates again; and
7. append exact evidence and remaining risk to the progress file.

Do not patch around a broken seam. If an arc exposes a faulty architectural
assumption, stop, explain the conflict and the smallest replacement, and ask
only when the replacement changes a public interface. Tests should protect
behavior, not implementation shape; improve tests that break during a
behavior-preserving simplification because they coupled to internals.

After all arcs and live acceptance are green, leave a reviewable diff plus an
evidence summary for Codex. Codex will independently review the implementation
before final commit or release handoff.

Minimum final Tend gates from `/Users/brianmeier/dev/michiadas/tend`:

```sh
bun test
bun run check-types
bun run build
bun run build:sidecar
cargo test --manifest-path src-tauri/Cargo.toml
bun run tauri:build
bun test site
git diff --check
```

Discover and run the complete personal-config suite in `brian-setup` rather
than copying a potentially stale command here. The intentionally RED test named
`SIGTERM bounds a real daemon even when admitted context code never settles`
belongs to the separate shutdown goal. Preserve and report it separately if it
is the only obstruction to a clean aggregate `bun test`; do not hide it or
misreport the suite as fully green.

Status: approved and ready for one builder session.

Date: 2026-08-12

This plan extends `tend/docs/rebuild-plan.md`. Arc D makes the approved law
changes before implementation reaches the public interfaces.

It combines:

- Brian's original rebuild plan and later corrections;
- the verified current Tend and `ai-sharing/brian-setup` trees;
- Fable 5's architecture report,
  `act-as-an-architecture-kind-dewdrop.md`;
- Fable 5's revised two-role/UI report,
  `read-the-complete-architecture-peaceful-treasure.md`; and
- one reconciliation pass focused on control, scalability, and the requirement
  that Workers completely replace hidden Pi subagents in the Tend profile.

## 1. Outcome

Tend should feel alive because contexts continuously observe the outside world
and create or update visible objects. It should not feel autonomous in the
dangerous sense: discovering work does not start work.

The minimal daily-driver outcome is:

1. Planner, PR-review, and PR-babysitting contexts discover external facts and
   automatically render current UI objects.
2. Their specialist sessions start only after an explicit user action.
3. Workers may delegate to other Workers, inspect their state and workspace,
   exchange durable messages at any time, and wait for messages or lifecycle
   changes.
4. There is no hard Worker-count cap.
5. Every Worker is visible and attributable. No Tend-profile Pi subagent can
   create an invisible parallel agent tree.
6. Frontline Workers remain first-class peers. Background Workers are bounded,
   visible collaborators grouped with the Worker or goal that owns them.
7. Native/legacy Pi behavior remains available for Beehive. The Tend profile is
   a real enforcement boundary, not a prompt suggestion.
8. Unusual workflows use task-specific ephemeral contexts. We do not create a
   permanent context for every possible monitor or watcher.

## 2. Non-negotiable alignment contract

### 2.1 Observation is not execution

A context loop may fetch, reconcile, and draw external facts automatically. It
must not clone a repository, spawn a session, start a review, begin
babysitting, or start planning merely because it observed an eligible object.

For Brian's Planner, PR Reviewers, and PR Babysitters contexts:

```text
external event -> visible object -> explicit CTA -> prepare -> spawn -> work
```

The action behind the CTA is marked user-only in the new core authorization
surface. An agent cannot invoke it on the user's behalf.

The Workers context is intentionally different: `delegate` is callable by
frontline and background Workers because Worker-to-Worker delegation is the
replacement for subagents. A context may also use the same userland delegation
controller after an explicit user-dispatched context action. Being technically
capable of spawning from context code is not permission for Brian's loops to
auto-spawn.

### 2.2 Visible, attributable collaboration

- Every collaborator is a real Tend session.
- Every spawn has an immutable origin derived from authenticated caller
  identity.
- Every background Worker has a current supervisor or an explicit visible goal
  group. Losing its supervisor cancels and archives its supervised background
  subtree; it never becomes an unattended orphan.
- Resting is a normal visible terminal state; natural completion does not erase
  evidence.
- Messages are speech, not authority. Receiving mail never executes an action,
  revives a session, or grants a capability.
- The user always retains explicit stop, dismiss, archive, revive, and move
  affordances.
- There is no enforced numeric capacity. Optional budget UI is advisory only.

### 2.3 Replacement before removal

The Tend profile must not disable Pi subagents until Tend Workers can already:

- delegate both Worker roles;
- choose shared or isolated workspaces;
- inspect peer identity, role, state, progress, and working directory;
- send and receive durable messages;
- wait for a reply or for another Worker to rest;
- survive daemon and context restarts without losing the collaboration graph;
  and
- prove these behaviors in a real multi-Worker E2E.

This tightens Fable's proposed dependency: the subagent disable follows the
complete collaboration slice, not merely the first roster/delegate task.

### 2.4 Product vocabulary

- **Verbs** are Tend's built-in capabilities, such as `sessions.archive`.
- **Actions** are context-authored typed operations, such as `plan`, `review`,
  or `delegate`.
- **Tools** are the agent-facing projection of the verbs and actions that the
  authenticated session may call.
- **Commands** means actual terminal/shell commands only.

`actions` cleanly replaces the current public `commands` concept before 1.0.
The rename is end-to-end: `ContextConfig.actions`, `ActionSection`, the
`actions.<contextId>.<action>` route/tool namespace, app view dispatch, error
copy, tests, shipped templates, Brian's contexts, documentation, architecture
examples, and website language. Tend does not carry both names or a permanent
compatibility alias. A context still using `commands:` receives one targeted
load error telling its author to rename it to `actions:`.

### 2.5 One verb, one implementation

The app does not own alternative session behavior. App affordances and agent
tools are projections of the same SDK definition and route to the same verb
implementation. They may have different authenticated scope, implied inputs,
and presentation, but never different archive, kill, restore, or cleanup
semantics.

For this plan specifically, there is exactly one `sessions.archive` path. It
dispatches the recorded lifecycle-owner context's generic session-lifecycle hook before it
commits the archive. The app's Archive button, a context closure, and any agent
surface authorized to archive all reach that same implementation. There is no
Workers-only UI handler and no disappearance-watching substitute.

## 3. The three implementation layers

| Layer | Owns | Must not own |
|---|---|---|
| Tend core / public SDK | authenticated action-caller identity, generic action access, durable session-to-session mail, bounded waiting, one derived capability catalogue, generic session lifecycle dispatch, default mail affordances | Worker roles, Worker parentage, PRs, tickets, workspace paths, Pi profiles, orchestration policy |
| Shipped copy-owned context source | examples of reactive objects and explicit actions, implemented only with the public SDK | privileged behavior or hidden runtime hooks |
| Brian's config and Pi profile | two Worker roles, roster, delegation policy, workspace strategy, reactive personal contexts, specialist prompts, native-vs-Tend Pi behavior | changes that every Tend user is forced to inherit |

Worker is therefore a userland role played by an ordinary Tend session. Core
does not gain a Worker registry, `parentId`, role enum, generic metadata bag, or
delegate verb.

```mermaid
flowchart LR
  Outside["GitHub / Linear / task-specific source"] --> Loop["Context loop"]
  Loop --> Object["Visible reactive object"]
  Object -->|"user CTA"| Action["Permissioned context action"]
  Action --> Controller["User-owned Worker/controller policy"]
  Controller --> Session["Ordinary Tend session"]
  Session --> Mail["Core session mail + await"]
  Session --> Roster["Workers-context roster"]
  Roster --> View["Workers region and grouped cards"]
```

## 4. Tend core amendments

These are public changes and require an amendment to
`tend/docs/rebuild-plan.md` before implementation.

### 4.1 Authenticated action caller

Actions receive caller identity that comes from the verified wire credential,
not action input:

```ts
type ActionCaller =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }

type ActionAccess = "all" | "user"
```

`ctx.caller` is available while an action runs. An action may declare
`access: "user"`; the default preserves today's user-and-agent behavior.
User-only actions are omitted from agent tool projection and are also refused
at the daemon boundary if called with a session credential.

`ActionCaller` deliberately contains only the principals that authenticate an
action route: user and agent session. Context loops and closures do not call
action routes; they call shared functions or the Tend SDK directly. Context
provenance belongs in `WorkerOrigin`/`MessageAuthor`, not this authorization
union.

Consumers:

- Planner/Review/Babysit approval actions use `access: "user"`.
- Workers `delegate` remains `access: "all"`.
- The Workers roster stamps origin from `ctx.caller`.
- Workers actions use the caller to enforce supervisor/dismiss
  policy without trusting self-reported session IDs.

### 4.2 Kernel mail

Add one write capability and two reads to the public session surface:

```ts
type MessageAuthor =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }
  | { kind: "context"; contextId: string }

type SessionMessage = {
  id: string
  revision: number
  from: MessageAuthor
  body: string
  createdAt: string
}

interface TendSessions {
  // Tenth verb. Author is stamped from the credential.
  send(input: { id: string; body: string }): Promise<void>

  // Read. Agents read their own inbox; users may address any session.
  messages(input?: {
    id?: string
    afterRevision?: number
    limit?: number
  }): Promise<{ messages: SessionMessage[]; nextRevision: number }>

  // Read-side parking only. It never holds the state writer.
  await(input: {
    message?: { afterRevision: number }
    session?: { id: string; until: "resting" | "alive" | "gone" }
    timeoutMs?: number
  }): Promise<
    | { kind: "message"; revision: number }
    | { kind: "session"; state: "resting" | "alive" | "gone" }
    | { kind: "timeout" }
  >
}
```

Final naming and page shapes are pinned during the spec amendment, but these
semantics are required:

- ordered, durable, author-stamped delivery;
- idempotent retry using the existing invocation identity;
- mail to a resting session does not revive it;
- move and daemon restart preserve the mailbox;
- archive preserves it; deletion follows the existing kill semantics;
- `await` wakes on mail, lifecycle change, timeout, cancellation, or shutdown;
- no polling loop and no writer-lock occupancy while parked;
- agents read only their own inbox; they never impersonate a recipient;
- lifecycle inspection and send scope follow the approved Q1 policy;
- message bodies have an explicit byte limit and each mailbox has explicit
  backpressure/retention behavior with a speakable failure; and
- full message bodies are fetched through `messages`, not duplicated into
  every immutable canvas snapshot. The snapshot carries only the minimal mail
  summary needed for the default unread affordance.

The last two constraints are deliberate scalability protections after Tend's
past memory incident. No unbounded mailbox is repeatedly copied through the
state document, wire, and renderer.

### 4.3 One derived tool catalogue

The single compile-time-checked definition list expands from write verbs alone
to descriptors with `kind: "verb" | "read"`. It derives:

- the public SDK projection;
- procedures and schema pins;
- app affordances where applicable; and
- Pi agent tools with their narrower authorization.

The list gains `sessions.send`, `sessions.messages`, and `sessions.await` while
the write-verb count moves from nine to ten. `tend.manage` remains local
lifecycle hosting, not a verb or agent tool.

### 4.4 Generic context-owned session lifecycle

Archive/kill must be able to release resources owned by context code without
teaching Tend core what a Worker or shallow clone is. Add one explicit
context-authoring section:

```ts
type SessionRemovalReason = "archive" | "kill"

type SessionLifecycleSection<Region, Card> = {
  remove(
    tend: Tend<Region, Card>,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
    ctx: ContextProps,
  ): Promise<void> | void

  restore?(
    tend: Tend<Region, Card>,
    session: { id: string; displayName: string },
    ctx: ContextProps,
  ): Promise<void> | void
}

defineContext({
  // ...
  sessionLifecycle: { remove, restore },
})
```

At spawn, Tend records a narrow core fact when this section exists:

```ts
type SessionLifecycleOwner = { contextId: string }
```

This is not authored metadata and has no Worker semantics. It is the durable
dispatch address needed so move, daemon restart, archive, and restore still
reach the code that owns the session's external resources. It rides the live
and archived record and does not change when the session moves.

The one core implementation of `sessions.archive` and `sessions.kill` uses
this ordering:

1. Resolve and authenticate the session and its lifecycle owner.
2. Stop terminal custody so the process can no longer write into its workspace.
3. Invoke `sessionLifecycle.remove` on the lifecycle owner's current
   activation, outside the state-writer lock. The hook may use its ordinary
   context-scoped Tend handle, including recursively archiving supervised
   background sessions that are still managed by that context.
4. Only after the hook succeeds, commit the one requested disposition: retain
   the whole dead record in the archive for `archive`; remove it for `kill`.

Failure is fail-closed and visible. If cleanup throws, times out, is cancelled
by reload/shutdown, or the lifecycle owner is unavailable, the verb refuses,
the stopped session remains on the canvas as resting, and the error is drawn.
It is safe to retry. The Workers hook writes its own durable, idempotent cleanup
intent before side effects, so daemon death between steps resumes rather than
leaks or double-deletes.

`sessions.restore` invokes the same recorded owner's `restore` hook before the
archived record returns to the canvas. Failure leaves it archived. This lets
the Workers context recreate a deleted managed clone before a later revive can
use the recorded `cwd`.

Move is not removal: it neither runs cleanup nor rewrites lifecycle ownership.
A moved Worker therefore keeps its workspace until its eventual archive/kill.
Moving a background Worker out of Workers detaches it from active supervision;
its immutable origin and lifecycle owner remain for audit and cleanup.

This lifecycle section is the smallest honest seam because:

- routing the app through a special context action would fork the SDK and
  violate the invariant;
- detecting disappearance cannot distinguish move from archive/kill;
- a generic session-inspection read reports outcomes too late to make archive
  mean cleanup completed; and
- core cannot safely delete an arbitrary `cwd`, while the context can validate
  its private managed root and policy.

### 4.5 Default mail UI

The default card receives a small unread summary, a message drawer, and a user
send affordance. This is droppable source under the existing `tend/ui` model.
It does not define Worker hierarchy. Message bodies load on demand.

### 4.6 Explicitly deferred or rejected core changes

- No `worker.spawn` or `delegate` verb.
- No Worker role or parent on `SessionRecord`.
- No generic authored metadata bag.
- No daemon knowledge of Pi subagents.
- No hard or soft capacity enforcement in core.
- No broad `ContextProps` card-readback surface for this feature.
- No core workspace field in the first slice. The Workers roster exposes the
  workspace honestly to its own agents and UI. A generic workspace fact can be
  reconsidered only after real use proves a cross-context consumer.
- No core workspace deletion or generic filesystem finalizer. Tend core cannot
  safely infer that an arbitrary session `cwd` is disposable; the generic
  lifecycle dispatcher calls the Workers context, which owns and proves the
  managed-clone boundary.

## 5. Brian's Workers context

### 5.1 Roles

#### Frontline Worker

- Durable first-class peer for broad or continuing work.
- Always rendered top-level, even when another Worker initiated it.
- May spawn frontline or background Workers.
- Uses a durable isolated workspace by default.
- Rests and revives; never auto-archives or auto-kills.

#### Background Worker

- Bounded collaborator for one goal, replacing a Pi subagent.
- Fully visible and grouped under its current supervisor or context goal.
- May also spawn either role when its task needs delegation.
- Uses an ephemeral isolated workspace by default.
- Reports, exits naturally to resting, and remains visible until the approved
  dismiss/archive policy runs.

Role changes behavior only in Brian's controller, prompts, roster, workspace
policy, and view. Both roles use identical Tend core messaging and waiting.

### 5.2 Durable roster

The Workers context owns a private, atomic, validated roster under Tend's
user-state directory:

```ts
type WorkerRole = "frontline" | "background"

type WorkerOrigin =
  | { kind: "user" }
  | { kind: "session"; sessionId: string }
  | { kind: "context"; contextId: string; goal: string }

type WorkerWorkspace =
  | { mode: "shared"; cwd: string }
  | {
      mode: "isolated"
      cwd: string
      repository: string
      branch: string
    }

type RosterEntry = {
  slot: string
  role: WorkerRole
  origin: WorkerOrigin          // immutable, wire-truth caller
  supervisor: string | null     // fixed at spawn; background only
  root: string                  // stable tree/group identity
  goal: string
  workspace: WorkerWorkspace
  sessionId?: string
  outcome?: { at: string; summary: string }
  departed?: boolean
}
```

The roster is userland state, not a draw and not process memory:

- `delegate` writes an intent before spawn and fills `sessionId` after spawn.
- A `worker:<slot>` display-name prefix is the crash-safe join key.
- Reconciliation derives live/pending counts from roster plus `ctx.sessions`;
  the current in-memory `pendingWorkers` counter disappears.
- Restart repairs intent/session gaps without double-spawning.
- Moved-in unknown sessions go to a visible `ungrouped` lane.
- Moved-out sessions remain in the audit roster as departed.
- The state directory and file use owner-only permissions, reject symlinks,
  validate all loaded JSON, and write with temp-plus-rename.

### 5.3 Context action surface

The exact schemas are user configuration, not Tend SDK:

```ts
delegate({
  role: "frontline" | "background",
  goal: string,
  workspace?:
    | { mode: "shared" }
    | {
        mode: "isolated",
        repository?: string,
        branch?: string
      }
})

inspect({ sessionId?: string, root?: string })
dismiss({ sessionId: string })
stopTree({ root: string })
```

- `delegate` is available to the user and to both Worker roles. Role supplies
  defaults; the caller may choose shared versus isolated operation.
- `inspect` returns roster identity, origin, supervisor, goal, live/resting
  state, last progress/mail revision, and workspace path. This is the stable
  peer-inspection seam requested by Brian.
- `dismiss` follows the approved Q2 lifecycle and never archives if workspace
  cleanup fails.
- `stopTree` is user-only emergency control. It stops visible background work
  in a selected tree without imposing a standing Worker-count cap and never
  silently destroys a frontline Worker.

Other personal contexts call the same userland controller from explicit
user-only actions. They do not need a Tend cross-context action-invocation API.

### 5.4 Lifecycle rules

| Event | Required behavior |
|---|---|
| Worker rests | Remains visible and grouped. Mail accumulates without revival. |
| Frontline initiates frontline | New Worker is top-level with a quiet origin indicator, never nested. |
| Background initiates background | Child nests under the nearest frontline root or context-goal group with deterministic depth. |
| User/context starts background | Top-level scoped chip or goal-labeled group; never hidden. |
| Supervisor rests | Group stays intact. Rest is normal, not death. |
| Supervisor is killed/archived | Cancel every supervised background descendant, archive it, and reclaim every Tend-managed isolated clone. Frontline Workers are peers and are never swept by ancestry. |
| Session moves out | Grouping disappears because it is Workers-context UI; origin, mail, and lifecycle ownership survive. A moved background Worker detaches from the active supervised cascade and loses Workers-context actions. |
| Session moves back | Re-adopt by `worker:<slot>`; it may explicitly rejoin supervision if the original supervisor still exists. Unknown arrivals remain visible as ungrouped. |
| Background goal completes | Send report, exit naturally to resting, retain card/mail/outcome, then apply approved dismiss policy. |
| Frontline goal pauses/completes | Rest. Archive/kill only by explicit user action. |

### 5.5 Archival and disk reclamation

Archiving a Worker also reclaims its Tend-managed isolated shallow clone.
Shared workspaces and paths outside the Workers managed root are never deleted.

The one SDK `sessions.archive`/`sessions.kill` implementation invokes the
Workers context's `sessionLifecycle.remove` hook. That hook keeps cleanup
crash-safe and idempotent:

1. Persist a cleanup intent containing the roster slot and validated managed
   workspace path.
2. Core stops terminal custody, then calls the hook before committing archive
   or kill.
3. The hook recursively archives supervised background descendants
   deepest-first, then removes the target's clone. Each nested archive goes
   through the same core verb and hook; there is no private cleanup path.
4. The hook removes the completed intent only after validated clone removal.
   A failed removal leaves the session resting and visible, leaves the intent
   queued, and makes the originating SDK call fail speakably.
5. On every context activation, reconcile the cleanup queue and scan only the
   validated Workers-managed root for rostered stale clones. Never traverse or
   delete arbitrary repository paths.

Cascade cancellation walks background descendants deepest-first. Each child is
archived and its clone reclaimed; failures remain explicit in the Workers
region and are retried. The supervisor's own managed clone follows the same
rule. A frontline Worker created by that supervisor remains top-level and is
not a descendant for cleanup purposes.

The roster retains the repository/branch recipe after archive. The lifecycle
`restore` hook recreates the clone at the same managed path before the single
SDK restore implementation returns the record to the canvas. This prevents a
later revive from pointing at a deleted directory.

### 5.6 No hidden hard capacity

Remove `MAX_LIVE_WORKERS = 10`. Any displayed budget is a warning/summary, not
an authorization failure. Visibility, lineage,
and the user-only `stopTree` control are the safety mechanisms.

## 6. Reactive personal contexts

### 6.1 Planner

- Loop paginates assigned Linear tickets and draws objects grouped by Linear's
  project.
- No clone and no session before **Plan**.
- `plan` is user-only, re-reads the selected ticket, refuses stale identity,
  prepares the workspace, and spawns one Tend-profile session.

### 6.2 PR Reviewers

- Loop draws incoming review requests, stack facts, and CI state.
- No waiting shell, checkout, or session on discovery.
- **Review** is user-only and performs point-read -> prepare -> spawn.
- Merge cleanup calls the one SDK archive verb. Core stops terminal custody,
  the context lifecycle hook removes the managed checkout, and only then does
  core commit the archive; failure leaves the session visible and recoverable.

### 6.3 PR Babysitters

- Loop draws authored PRs and their actionable state.
- No babysitting starts on discovery.
- **Babysit** is user-only and spawns one focused session for that PR.
- There is no single babysitter orchestrator spawning hidden subagents.

### 6.4 Ephemeral contexts

An unusual monitor or very particular visualization should be an ordinary
task-specific context directory with its own loop, actions, and view. It may be
created for one task and removed when done. Nothing in this plan seeks a
one-to-one permanent context for every existing Pi monitor or watcher.

## 7. Pi profile cutover

The profile remains toggleable:

- `native`: Brian's current Beehive/Pi setup remains byte-for-byte behaviorally
  unchanged, including its existing subagent mechanisms.
- `tend`: visible Workers replace Pi subagents.

For the Tend profile, enforcement is registration-level and keyed from the
live profile, not captured startup environment:

- do not register the Pi subagent tools;
- make the MCP code-mode `agent()` path refuse with one clear sentence;
- remove/condition Tend-profile advertising in the subagent skill and Pi docs;
- strip Tend session credentials from any legacy child-process escape hatch;
  and
- verify a mid-session profile switch changes the surface without changing the
  native profile.

Directly launching arbitrary processes remains possible because Tend trusts
user-owned code. The promise is narrower and testable: the supported Pi
subagent surfaces cannot create hidden agents in the Tend profile.

`ai-pr-review` gets a Tend mode only after Workers mail is live. A frontline
coordinator delegates visible background specialist Workers and fans in their
reports through `send`/`await`. Native mode stays unchanged. There is no
temporary Tend mode that quietly falls back to the old hidden-subagent design.

## 8. Workers UI design and build

Worker hierarchy is a Workers-context draw/view, not a core app hierarchy.
The same builder designs and implements it against Tend's existing visual
language, then includes the frozen result in the final Codex review.

### F1 — design

Inputs:

- current Tend tokens, typography, spacing, motion, and shared primitives;
- current light and dark screenshots;
- existing PR stack rendering as grouped-tree prior art; and
- the finalized `WorkersRegion` data contract from the roster arc.

Required states:

- empty, loading, failure;
- running, resting, returned, and completed;
- frontline top-level peers;
- background nesting and grandchildren;
- context-goal groups;
- cascade-cleanup failures and ungrouped sessions;
- unread mail;
- responsive full-screen and floating-window layouts;
- deterministic recency ordering with the existing ordering affordance;
- motion that respects reduced-motion preferences; and
- light/dark, keyboard, focus, contrast, and failure-announcement behavior.

F1 ends with an implementation-ready state/interaction specification in this
repository before UI code. Stop for Brian only if the design changes a public
interface or approved product behavior.

### F2 — build and verify

The builder implements the approved `tend.view.tsx` and draw projection using
existing Tend UI primitives. It adds no parallel design system. Verification
includes view tests and Computer Use against the installed app with a live
multi-Worker tree in both themes, proving that every session in state is
rendered somewhere.

Provisional userland draw contract:

```ts
type WorkersRegion = {
  summary: { live: number; resting: number; advisoryBudget?: number }
  groups: Array<{
    head:
      | { kind: "frontline"; sessionId: string }
      | { kind: "goal"; label: string }
    members: Array<{
      sessionId: string
      role: "frontline" | "background"
      depth: number
      status: "running" | "resting" | "returned"
      goal: string
      unread: number
    }>
  }>
  ungrouped: string[]
}
```

F1 may amend this draw shape because it is copy-owned userland UI, not a public
SDK contract.

## 9. Implementation arcs

Every arc begins with behavior-first tests where applicable and ends with:

1. targeted and full relevant gates;
2. a simplification/reuse pass with no interface change;
3. a builder review against this plan and the rebuild law;
4. repair of findings followed by a second green run; and
5. a progress-log entry with evidence and finding disposition.

Keep the arcs serial where they share files or invariants. Work may be
parallelized inside the same builder session only when scopes are provably
file-disjoint and their state transitions do not depend on one another.

### CP-0 — product/interface approval: complete

Brian approved this plan as amendment and implementation input on 2026-08-12.

### Arc D — law amendment

Goal: amend `tend/docs/rebuild-plan.md` so it explicitly admits the tenth verb,
two reads, one derived catalogue, the `commands` -> `actions` public rename,
`ctx.caller`, user-only actions, bounded mail
projection, generic context-owned session lifecycle dispatch, and
objects-before-sessions for Planner/Review/Babysit. It also pins the invariant
that app affordances and agent tools use the same SDK verb implementations.

The amendment also states that Worker roles/hierarchy remain per-context
userland policy. Land this exact public contract in law before core code.

### Arc N — context actions naming cutover

Goal: replace the public context `commands` concept with `actions` end to end:
SDK/config types, host/runtime names, `actions.<context>.<action>` wire and tool
namespace, app view dispatch, refusals, tests, all shipped context source,
Brian's context source, architecture/user documentation, and website copy.
There is no dual registration or compatibility alias; stale copied source gets
the one targeted migration error. All existing action behavior remains
unchanged.

### Arc B1 — caller identity and action access

Goal: carry caller identity through the action host and enforce
`access: "user"` at projection and invocation boundaries without changing
existing action behavior.

### Arc B2 — durable mail and bounded waiting

Goal: add `send`, `messages`, and `await`; persistence/migration; author and
retry truth; move/archive/restart semantics; bounded storage; shutdown drain;
and the one-list projections.

### Arc B3 — default mail affordances

Goal: add the minimal unread summary, lazy message drawer, and user-send path
to droppable default source. Verify both themes before landing.

### Arc B4 — one-path session lifecycle

Goal: add durable lifecycle-owner dispatch and context `remove`/`restore`
hooks inside the existing kill/archive/restore implementations. Prove app,
context, direct API, and authorized agent projections converge on those same
verb implementations; move retains the lifecycle owner; unavailable/failed
cleanup stops the process but refuses record removal; restart and retry are
idempotent.

### Arc W1 — roster, workspace policy, and two-role delegation

Goal: replace the cap/counter controller with the durable intent-first roster,
both roles, optional shared/isolated workspaces, authenticated origin, inspect,
and restart reconciliation.

### Arc W2 — collaboration and lifecycle

Goal: adopt mail/await, reports, the B4 lifecycle seam, cascade cancellation,
crash-safe clone reclamation, dismiss ordering, user-only tree stop, moves, arrivals,
restore/reprovision, and natural-rest completion. Prove both roles can delegate
both roles and communicate continuously.

### Arc W3 / F1 / F2 — projection and Workers UI

Goal: produce the complete grouping draw, record the UI state/interaction
design, implement it with Tend's existing system, and verify it through
Computer Use.

### Arc P — Tend-profile subagent removal

Goal: only after W2 E2E is green, hard-disable supported Pi subagent surfaces in
the Tend profile while proving native behavior and live profile switching are
unchanged.

### Arc R — reactive contexts

Goal: convert Brian's Planner, PR Reviewers, and PR Babysitters copies to
object-first, user-approved execution. Update the shipped copy-owned templates
separately where the approved law changes their default behavior; Tend never
overwrites Brian's copies.

### Arc A — adoption

Goal: implement Tend-native `ai-pr-review` with frontline/background Workers,
then run a real Computer Use E2E covering:

- automatic object discovery without automatic session creation;
- explicit approval and workspace preparation;
- frontline and nested background delegation;
- peer inspection and workspace visibility;
- continuous bidirectional mail and wait;
- report -> rest -> dismiss;
- supervisor archive/kill -> background subtree cancelled and archived -> all
  managed clones reclaimed;
- daemon restart reconciliation;
- move/revive behavior;
- no hidden Pi subagent surface in Tend mode; and
- unchanged native profile behavior.

### CP-3 — daily-driver checkpoint

Brian uses the minimal Tend profile for real work before two-role Worker
semantics are considered for upstream inclusion in shipped templates.

## 10. Verification matrix

| Risk | Required proof |
|---|---|
| Discovery starts agents | Negative tests: no session, checkout, or process exists before user CTA |
| Agent bypasses approval | User-only action omitted from tools and refused with an agent credential |
| Hidden subagents remain | Tend-profile tool inventory plus refusal tests for every supported Pi path |
| Native setup regresses | Byte-identical/native behavior tests, including one real native subagent run |
| Runaway invisible graph | Every roster/live session rendered; immutable origins; explicit goal/ungrouped lanes; user-only tree stop |
| Hard cap returns | Tests delegate beyond ten and observe no capacity refusal |
| Restart duplicates/loss | Crash between intent and spawn; daemon/context restart reconciliation |
| Mail revives work | Resting recipient stays resting after send |
| Mail leaks/spoofs | Own-inbox authorization, wire-stamped author, size/backpressure bounds, retry dedupe |
| Await leaks resources | Cancellation, timeout, shutdown drain, and memory/handle stability tests |
| Cleanup loses evidence | Failed workspace removal leaves session unarchived and visible |
| Caller-specific archive behavior | App, context, API, and authorized agent projections all reach the same archive implementation and lifecycle hook |
| Generic archive leaks disk | Direct app/API archive invokes the same lifecycle hook and reclaims only validated managed clones before commit |
| Supervisor loss leaves agents running | Descendant cascade test proves every background process is cancelled and session archived; frontline peers survive |
| Restore points at deleted clone | Restore reconciliation recreates the same managed path before revive |
| UI hides a session | State-document-to-rendered-session cross-check in Computer Use |
| Refactor changes behavior | Behavior tests survive simplification; implementation-coupled tests are improved, not preserved blindly |

The full Tend Bun, type, UI build, native build, and Rust gates run at each
core/UI checkpoint. Personal-config arcs run their own complete test suite in
both profiles. Live installation happens only after build identity and both
Rust-side versions move together and Brian performs the existing install
ritual.

## 11. Decisions

The architecture review surfaced eight choices. Brian resolved the first three
explicitly on 2026-08-12 and approved the remaining defaults with this builder
handoff. Changing any of them now is a product/interface change.

1. **Agent send scope — decided.** An agent may send to any session on
   its hosting daemon; it may read only its own inbox. Mail is visible speech,
   and cross-context move must not sever a report path.
2. **Background end state — decided.** Report -> natural rest -> explicit
   Dismiss. Do not add timed auto-archive initially. This keeps evidence and
   control visible; automation can be added after daily use.
3. **Supervisor death — decided.** Cancel and archive the entire supervised
   background subtree and reclaim all of its Tend-managed shallow clones.
   Frontline Workers are peers, so they survive.
4. **Workspace as a core fact — decided.** No in the first slice. The
   Workers roster and `inspect` action provide the required directory truth;
   revisit only if a second context needs a generic field.
5. **Message typography — decided.** User/context mail is in print and agent mail is in
   the hand, extending Tend's existing two-voice convention.
6. **Read cursor — decided.** Receiver/client-owned cursor, not another
   shared write. Message revisions are durable; "seen" is local presentation.
7. **Fan-out budget — decided.** Optional per-root advisory count in the
   region, never a refusal and never a global/hard cap.
8. **`ai-pr-review` interim — decided.** No degraded Tend interim. Keep
   native behavior available until the complete Worker replacement is green,
   then switch the Tend profile directly to visible background specialists.

## 12. Definition of done

This goal is done only when:

- the approved public contract is law and implemented;
- the app and agents project one SDK and never carry alternate session-verb
  implementations;
- Workers replace supported Pi subagents in Tend mode without weakening native
  mode;
- there is no hard Worker cap;
- collaboration, inspection, isolation choice, messaging, waiting, lineage,
  grouping, and cleanup are real rather than prompt conventions;
- archiving any Worker reclaims its managed shallow clone, supervisor loss
  cascades through background descendants, and restore reprovisions before
  revive;
- reactive contexts create objects automatically and sessions only on explicit
  approval;
- the Workers UI follows Tend's existing visual language and is verified in
  light and dark through Computer Use;
- all review/simplification gates are green;
- the real multi-Worker E2E passes; and
- progress documentation explains the architecture and the tested user flows.

## Amendment — 2026-08-12, Brian: UI descoped, SDK firmness instead

All UI design/build/acceptance work in this plan (§8 F1/F2, the Workers UI
rows of §9 and §10, and the UI items of Arc A's E2E) is descoped. Context UI
is user configuration and stays flexible; Brian builds it himself later. The
folder-model view and `workers-ui-spec.md` from the descoped arc remain in
the tree as inputs, not deliverables. In their place: an evidence-based
SDK-firmness review (`sdk-firmness.md` beside this file) proving the public
SDK supports every behavior this plan asked for — including the folder UI as
pure userland — with gaps named honestly. Arc A's live acceptance narrows to
the functional E2E. Arcs P and R stand unchanged.

## Amendment — 2026-08-31, Brian: UI and agents share context actions

The earlier statements that Plan/Review/Babysit-style actions are necessarily
user-only are superseded. Observation still never executes: a loop may draw an
eligible object but may not start work from seeing it. Execution begins only
through an explicit context-authored action. A context may publish that same
action to agents in other contexts with `access: "all"`; the UI and agent then
invoke one route and one closure, including the same point-read, authority
checks, deduplication, workspace preparation, spawn decision, and lifecycle
ownership. Tend core carries only generic spawn and action-routing machinery;
workflow names and meanings remain user configuration.

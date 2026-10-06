# Visual collaboration through contexts and their tools

Brian's original motivation is to keep work understandable while agents act:
saved contexts carry meaning, sessions visibly move between them or spawn other
sessions, and the human can inspect and steer using those contexts' controls.
A large hidden orchestration script makes that difficult.

## Governing boundary

A workflow is a group of ordinary contexts and the tools/actions that move or
spawn sessions. Tend has no workflow/run/stage entity, registry, lifecycle,
completion state or retention setting. Contexts own behavior and the actions
injected as tools. There is no required authored workflow package, shared run
schema or journal either: examples may use ordinary files/state when their
specific behavior needs them, and other contexts need not adopt that convention.

The view is user-owned React/board content showing context/session facts and
whatever relationships the author supplies. Tend does not infer edges, execute
a graph or derive permissions from it. Changing context code affects existing
workers only as that code decides.

## The two required examples

**PR continuation:** a worker opens a PR. A tool supplied by its context moves
that same session to the ordinary PRs context. PRs owns how review feedback is
handled and which actions are exposed there. The visible view shows the session
under PRs; conversation identity survives. There is no started/finished workflow
around this event and no workflow artifact to retain.

**Chunked build:** a context supplies a tool that spawns distinct workers for
parts of a build. That context chooses the briefs, permitted actions and how
results are brought back together. Its view can show workers and their related
contexts. A task list or record of results, if useful, is that context's own
ordinary data, not a required Tend run record.

Contexts can be created as needed, kept for reuse or removed through the user's
chosen configuration/tools. This does not require a workflow definition file,
run identifier, global graph, completion state or retention setting.

## What the visual experience must provide

- Show actual contexts and sessions, with authored purpose and relationships.
  A context may have no workers or several; it is not a box representing one agent.
- Distinguish moving a worker from spawning a new one. Keep identity, actual
  state and any authored explanation available to the person.
- Allow context-defined actions to steer work. The example Pause action interrupts
  immediately and stops new work under that context's control; Tend does not
  orchestrate a group behind the author's back.
- Show only known relationships/routes. Arbitrary code need not expose a complete
  static graph, and an arrow never grants a tool or executes a transition.
- Keep code/views/helpers/skills editable and optional. Context code decides what
  config edits mean for existing workers and whether any historical record is useful.
- Support phone, iPad and desktop equally through the daemon's existing hosting
  and action boundaries. Fable builds the authored frontend; Codex verifies it.

## Existing primitives and concrete constraints

| Capability | Current behavior | Work to prove |
| --- | --- | --- |
| Saved contexts | Files are discovered, activated and reloaded. | Make creating, explaining and revising cooperating contexts practical. |
| Same-session move | Ownership changes while identity/conversation and original resource custody remain; compatibility restrictions apply. | Show the PR example, its actual destination behavior and honest incompatible-move failure. |
| Spawn | Creates a distinct session; spawn does not invoke arrival. | Show the chunk example's handoff and result integration without duplicate workers on retries. |
| Arrival | Callback occurs after committed move. | The context handles any subsequent setup failure; Tend must not claim arbitrary authored effects committed atomically. |
| Actions/tools | Context code declares exposed actions; existing authority restricts calls. | Make the intended tools and visual controls understandable without new workflow verbs. |
| Views and board references | Contexts render authored views; boards link sessions. | Prove an authored visual composition and expose only a demonstrated missing neutral reference/read capability. |
| Interruption | Abort acknowledgement alone does not establish all work stopped. | Context-authored controls show pending/failed interruption and choose what they do next. |
| Context removal | Sessions and original cleanup custody have existing lifecycle guarantees. | Respect those guarantees when editing/removing context configuration, without inventing workflow retirement. |

Sources:

- [Architecture](../../docs/architecture.md#3-principal-user-flows), especially station, session,
  move, action and arrival definitions.
- [Session ownership and move](../../apps/daemon/src/sessions/session-host.ts),
  including `requireLikeHomes`, `moveSession` and its post-commit arrival call.
- [Context hosting](../../apps/daemon/src/contexts/context-hosting.ts), including
  discovery/removal, action access and arrival failure handling.
- [Session record](../../apps/daemon/src/state/state-document.ts) and
  [wire procedure access](../../apps/daemon/src/transport/procedures.ts).
- [Board references](../../packages/boards/src/board-geometry.ts),
  [linked-session display](../../packages/renderer/src/boards/glance.ts) and
  [shell move control](../../packages/renderer/src/shell/Shell.tsx).
- [Move acceptance scenario](../../tests/acceptance/lifecycle.test.ts): keeps
  identity, clone and original cleanup owner through a move and return. This
  suite copies external authored context fixtures; it is not a shipped workflow
  template or evidence of a live run in this audit.

The [architecture docs](../../docs/architecture.md) record an earlier disposable
Intake → Inspect → Prove → Done demonstration, preserving session IDs through
arrivals. The shipped examples currently do not provide a complete saved
multi-stage workflow of this kind. The core mechanics survived; the reusable
product experience needs to be recovered and extended.


## Delivery

Start with the two small examples using the existing SDK. Expose generic facts
or improve a neutral primitive only when the proof identifies a real gap. Build
reliable authored actions, visual composition, steering and agent guidance as
separate verifiable slices. No prescribed shared journal or framework is a
prerequisite for a context to participate.

- [WF-01 — Prove visible collaboration using ordinary contexts](issues/01-workflow-model.md)
- [WF-02 — Make authored moves and spawns recoverable](issues/02-stage-entry-and-routing.md)
- [WF-03 — Show context relationships and session movement](issues/03-live-workflow-map.md)
- [WF-04 — Steer sessions through context-defined controls](issues/04-workflow-steering.md)
- [WF-05 — Teach agents to compose and evolve contexts](issues/05-authoring-and-retention.md)

Reuse [context authoring](../context-authoring/spec.md),
[Context Builder](../context-builder/spec.md) and
[visual pairing skills](../session-sheets/issues/05-visual-pairing-skills.md).
Technical telemetry diagnoses the underlying operations; it is not a workflow
model. The full performance project remains after feature delivery.

## Correction recorded

> *This was generated by AI during triage.*

2026-09-05 — Removed the proposed shared run model and retention question.
History in a particular context remains ordinary user-owned data if its author
wants it. Tend does not need to know that several contexts form a workflow.

## Ephemeral contexts are a required capability

A worker may need a context that did not exist when work began. Its current
context can expose an authored tool to create that context on disk, activate or
hot-reload it and use it immediately. Brian's personal Workers configuration
will expose this capability to every worker; Planner will not. Tend does not
special-case either name or require a separate builder session.

These are ordinary contexts created as needed, optionally kept or removed by
user/authored code. They are not a new ephemeral type or workflow/run entity.
Creation does not automatically grant broader actions. Each context explicitly
defines its tools and behavior.

[CB-02 — Let authorized workers create and immediately use contexts](../context-builder/issues/02-worker-created-contexts.md)
proves the source → activation → usable destination path, including edits/reload
and move/spawn. Existing discovery is a foundation, not proof of a complete
agent-facing authoring path. Every proposed new SDK verb must be presented to
Brian and explicitly approved before implementation. Do not bypass that rule
with special endpoints or implied powers. Context configuration determines
whether an already-approved capability needs human input during ordinary use.

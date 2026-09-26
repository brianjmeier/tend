# Backlog

[Approved scoped goal and definition of success](success.md)

[Autonomous delivery decisions and delegation rules](decisions.md)

[Full sweep: delivery constraints, decisions and execution plan](sweep.md)

[What is Tend's, and what is yours](concepts.md) — the vocabulary a ticket
should be written in: a worker, a context, the conversation and the board are
Tend's own concepts; contexts, their actions, their views and one person's
naming conventions are the user's. Read it before writing a ticket that
decouples Tend from a personal setup.

One issue per file under `<feature>/issues/NN-slug.md`. Feature specs retain
context; this index links to the actionable tickets. Ticket files own status,
acceptance criteria, dependencies and open questions. Append discussion under
`Comments` and record the result when closing a ticket.

**132 open tickets of 151 ticket files** (recounted 2026-09-23 from each file's `Status:` line: 18 done, CH-09 and AG-02 built in PR #282; WC-01 excluded by Brian; the ten that read "built" await closing and count as open; AG-01 in progress in PR #282, no longer excluded since 2026-09-23; SDK-14, AG-02, CH-09 and LD-08 filed in PR #282). **[Launch priorities](launch-priorities.md)** ranks what is agent-ready and closest to launch, updated 2026-09-16. EFF-01–03 are complete in [PR #1](https://github.com/brianjmeier/tend/pull/1). The [implementation passes](implementation-passes.md)
define sequencing and safe parallel work; the sections below group features. `needs-triage` means evaluate scope and priority;
`needs-info` means information from Brian is still needed. Readiness is being updated during the sweep. A ready research ticket authorizes
a bounded investigation; it does not claim its dependent feature is built. UX tickets combine outstanding audit hypotheses with assigned Fable implementation
proposals; the [design delivery map](research/2026-09-05-fable-design-audit.md) owns their coverage. WC-01 (mailbox capacity) is excluded by Brian; AG-01 (non-Pi support) was, and is now in progress in PR #282.

Use the [local issue conventions](../docs/agents/issue-tracker.md) and
[triage labels](../docs/agents/triage-labels.md). New ideas become tickets here;
completed work can be removed once its history is committed, as Brian requested.

## Stations

[The project](stations/spec.md) — everything the Tiago and Nakul calls of
2026-09-17, the `poc/dynamic-station` proof and Brian's determinism ruling of
2026-09-18 touched, filed as one project so it is ranked as one. The pitch,
the stock cut, the extension model, the name, and what a model may do inside
a station. Brian's 2026-09-26 choice to use Station in the product, code and
folders has an ordered [migration series](stations/spec.md#station-vocabulary-migration).
The spec also carries the ranked original project tickets and adopted tickets
(LD-02, LD-04, CA-02, CB-01, CFG-01, CFG-02,
WC-02, WB-07, SDK-01, SDK-06, SDK-07, HR-01, HR-02, REL-04, WF-03), which stay
in their own tables here and carry a `Project:` line. The order is a proposal
for Brian to re-rank.

| Ticket | Type | Status |
| --- | --- | --- |
| [ST-01 — The pitch sentence and the five-minute demo](stations/issues/01-pitch-and-demo.md) | task | ready-for-human |
| [ST-02 — The name: choose it](stations/issues/02-the-name.md) | research | done |
| [ST-03 — Two launches: stock first, customizable second](stations/issues/03-two-launches.md) | decision | ready-for-human |
| [ST-04 — Answer a worker where you are: the quick reply](stations/issues/04-quick-reply.md) | task | ready-for-agent |
| [ST-05 — Two doors on first run / detach](stations/issues/05-two-doors.md) | task | ready-for-agent |
| [ST-06 — Native contexts are switches in Settings](stations/issues/06-native-switches.md) | task | ready-for-agent |
| [ST-07 — Install a context from a URL](stations/issues/07-install-from-url.md) | task | needs-triage |
| [ST-08 — Board authoring is Tend's: boardPlace, boardFlowchart and readDestination leave the examples](stations/issues/08-board-authoring-is-tends.md) | task | ready-for-agent |
| [ST-09 — Is a drawing better than typing: a benchmark for agent diagrams](stations/issues/09-drawing-benchmark.md) | research | ready-for-agent |
| [ST-10 — A context that holds no agent](stations/issues/10-no-agent-context.md) | research | ready-for-agent |
| [ST-11 — defineContext reads in one screen](stations/issues/11-define-context-one-screen.md) | task | done |
| [ST-12 — The determinism line: an ADR for models in stations](stations/issues/12-determinism-line-adr.md) | decision | ready-for-human |
| [ST-13 — A context without a view: the default decided face](stations/issues/13-words-only-improver.md) | task | ready-for-agent |
| [ST-14 — An honest eval set: labels from the ledger and from Brian's presses](stations/issues/14-honest-eval-set.md) | task | ready-for-agent |
| [ST-15 — Typed verdict tools: one review tool, a verdict the rail checks](stations/issues/15-typed-verdict-tools.md) | task | needs-triage |
| [ST-16 — A first-party inference endpoint for the daemon](stations/issues/16-inference-endpoint.md) | task | needs-info |
| [ST-17 — Jev spike: replay the prs ledger's landings through the six hold criteria](stations/issues/17-jev-ledger-spike.md) | research | ready-for-agent |
| [ST-18 — Rules proposed, not written: the Retrospective opens a PR with a situation, its rule and its fixture](stations/issues/18-rules-proposed-not-written.md) | task | ready-for-agent |
| [ST-19 — Fix with an agent: a station that cannot run still gets one](stations/issues/19-fix-with-an-agent.md) | task | done |
| [ST-21 — ST-16's inference key is a credential, entered in Settings › Credentials](stations/issues/21-inference-key-as-credential.md) | task | needs-triage |
| [ST-27 — Settings says when the station list cannot be read](stations/issues/27-stations-list-refusal.md) | task | done |
| [ST-28 — One public station contract](stations/issues/28-public-station-contract.md) | task | ready-for-agent |
| [ST-29 — Station names for authored source and its roots](stations/issues/29-authored-station-source.md) | task | ready-for-agent |
| [ST-30 — Name station owners in daemon and renderer code](stations/issues/30-station-code-owners.md) | task | ready-for-agent |
| [ST-31 — Versioned station state and wire across devices](stations/issues/31-versioned-station-state-and-wire.md) | task | ready-for-agent |
| [ST-32 — Cut over the installed stations with a proved rollback](stations/issues/32-installed-station-cutover.md) | task | ready-for-agent |
| [ST-33 — One station vocabulary in current docs and gates](stations/issues/33-station-docs-and-gates.md) | task | ready-for-agent |
| [ST-34 — Retire the legacy Tend-context aliases](stations/issues/34-retire-context-aliases.md) | task | ready-for-agent |

## Core stability

[Launch-grade daemon and connection](core-stability/spec.md) — from the
[core stability audit](research/2026-09-09-core-stability-audit.md), 2026-09-09.

Persisted diagnostics and a surviving daemon, a mechanical error model in
Effect and Rust, a deadline on every connection wait with named states,
ordered build versions, a versioned state document, one home per stability
idiom, and a fault harness. Brian's focus after the audit.

| Ticket | Type | Status |
| --- | --- | --- |
| [CS-01 — Persist daemon diagnostics and survive fatal errors](core-stability/issues/01-diagnostics-and-fatal-errors.md) | task | done |
| [CS-02 — Make the error model mechanical in Effect and Rust](core-stability/issues/02-error-model-rules.md) | task | done |
| [CS-03 — Put a deadline on every connection wait and name the states](core-stability/issues/03-connection-deadlines-and-states.md) | task | done |
| [CS-04 — Order build versions and refuse silent downgrade](core-stability/issues/04-version-skew.md) | task | done |
| [CS-05 — Version and quarantine the state document](core-stability/issues/05-state-document-versioning.md) | task | done |
| [CS-06 — Consolidate the stability idioms into shared modules](core-stability/issues/06-consolidate-idioms.md) | task | done |
| [CS-07 — Fault-injection harness for reconnect and restart](core-stability/issues/07-fault-harness.md) | task | done |
| [CS-08 — Reap the processes a worker leaves behind](core-stability/issues/08-worker-process-reaping.md) | task | ready-for-human |
| [CS-09 — A refused stream object says why, instead of reading as a dead socket](core-stability/issues/09-stream-refusal-carries-its-reason.md) | bug | ready-for-agent |
| [CS-10 — Every Worker that was running is working again after a reset](core-stability/issues/10-work-resumes-after-reset.md) | feature | needs-triage |
| [CS-16 — A hosted context's first transfer after a source change is refused without a reason](core-stability/issues/16-hosted-transfer-refused-once-per-change.md) | bug | needs-triage |
| [CS-22 — No test races its result against a short real sleep](core-stability/issues/22-tests-race-short-real-sleeps.md) | bug | done |

## Launch decoupling

[A stranger can install and run Tend](launch-decoupling/spec.md)

The first verified release, a getting-started page, the relay as a chosen
host, personal vocabulary out of core and docs, the machine roles the backlog
assumes, and the chat-surface arc as rankable tickets.

| Ticket | Type | Status |
| --- | --- | --- |
| [LD-01 — Cut and verify the first signed release](launch-decoupling/issues/01-first-release.md) | task | ready-for-human |
| [LD-02 — Desktop getting-started for a stranger](launch-decoupling/issues/02-getting-started.md) | task | ready-for-agent |
| [LD-03 — Make the relay a chosen host, like the terminal](launch-decoupling/issues/03-relay-posture.md) | task | ready-for-agent |
| [LD-04 — Remove personal vocabulary and stale versions from core and docs](launch-decoupling/issues/04-personal-vocabulary.md) | task | ready-for-agent |
| [LD-05 — Generalize the Mac/devbox roles the backlog assumes](launch-decoupling/issues/05-machine-roles.md) | research | ready-for-agent |
| [LD-06 — Bring the chat-surface arc into the backlog](launch-decoupling/issues/06-chat-surface-tickets.md) | task | done |
| [LD-07 — Drop the relay's browser page door](launch-decoupling/issues/07-drop-page-door.md) | task | needs-info |
| [LD-08 — A daemon run from source writes a `tend` launcher that runs](launch-decoupling/issues/08-source-daemon-launcher.md) | bug | needs-triage |
| [LD-09 — A fresh install's Workers draws instead of failing on unset facts](launch-decoupling/issues/09-fresh-workers-draws.md) | bug | done |

## SDK generality

["You can build your workflow inside Tend"](sdk-generality/spec.md) — the SDK
is the product: simple, minimal, generic. Seven interface changes, each stated
as code, from the 2026-09-10 SDK audit.

| Ticket | Type | Status |
| --- | --- | --- |
| [SDK-01 — Await a conversation's progress, and an idempotent spawn key](sdk-generality/issues/01-await-and-spawn-key.md) | task | ready-for-agent |
| [SDK-02 — Conversation verbs opaque to the program](sdk-generality/issues/02-opaque-conversation-verbs.md) | task | ready-for-agent |
| [SDK-03 — AgentProgram is pluggable: the transport contract](sdk-generality/issues/03-agent-program-transport.md) | task | ready-for-agent |
| [SDK-04 — Inbox rows and life marks carry icon and tone, not workflow words](sdk-generality/issues/04-inbox-and-life-marks.md) | task | ready-for-agent |
| [SDK-05 — Names are authored text: delete the join-key parser and the personal examples](sdk-generality/issues/05-names-are-text.md) | task | ready-for-agent |
| [SDK-06 — A durable per-context store](sdk-generality/issues/06-context-store.md) | task | ready-for-agent |
| [SDK-07 — A validate read for context source](sdk-generality/issues/07-validate-read.md) | task | ready-for-agent |
| [SDK-08 — A durable request from one context to another](sdk-generality/issues/08-inter-context-requests.md) | task | done |
| [SDK-09 — Board-authoring verbs in the kit](sdk-generality/issues/09-board-authoring-verbs.md) | task | needs-triage |
| [SDK-14 — Clean up the records a provider keeps after Tend is done with them](sdk-generality/issues/14-provider-record-cleanup.md) | task | needs-triage (deferred; PR #282) |

## Chat surface

[What the arc left for v2](chat-surface/spec.md) — the "v2 backlog" of
`docs/chat-surface-plan.md` and `docs/chat-surface-decisions.md`, made rankable.

| Ticket | Type | Status |
| --- | --- | --- |
| [CH-01 — Promote the chat components to the kit with pins](chat-surface/issues/01-kit-promotion.md) | task | ready-for-agent |
| [CH-02 — Drain an in-flight turn on daemon shutdown](chat-surface/issues/02-drain-on-shutdown.md) | task | ready-for-agent |
| [CH-03 — Fork and branch tree in the transcript](chat-surface/issues/03-fork-tree-ui.md) | task | ready-for-agent |
| [CH-04 — Extension surfaces in the transcript: widgets, highlighting, bash](chat-surface/issues/04-extension-surfaces.md) | task | needs-triage |
| [CH-05 — Floating chat windows](chat-surface/issues/05-floating-windows.md) | task | needs-triage |
| [CH-06 — Remove a queued prompt](chat-surface/issues/06-queue-removal.md) | task | needs-info |
| [CH-07 — Print a skill load as its own trace, not a file read](chat-surface/issues/07-skill-trace.md) | task | done |
| [CH-09 — The sidebar "+" starts a conversation on a non-pi station](chat-surface/issues/09-station-plus-starts-conversation.md) | bug | done |

## Releases

Cutting and shipping a build. Setup lives in [`docs/releases.md`](../docs/releases.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [REL-01 — Configure signing credentials and verify the first release](releases/issues/01-configure-release-credentials.md) | task | ready-for-human |
| [REL-02 — The alpha gate runs in minutes, not half an hour](releases/issues/02-fast-alpha-gate.md) | task | ready-for-agent |
| [REL-04 — Update Tend without manually replacing the app](releases/issues/04-app-updates.md) | task | in-progress |

## Workflow visualization

[Original motivation, current capability audit and open design questions](workflow-visualization/spec.md)

Saved context nodes define how work happens. Workers may move with history
intact or spawn distinct sessions for delegated chunks; agents and humans can
decide routes, inspect progress and steer the workflow. Recover this experience using authored
configuration and neutral primitives. Contexts own behavior through their actions/tools; both PR continuation and chunked builds are required.

| Ticket | Type | Status |
| --- | --- | --- |
| [WF-01 — Prove visible collaboration using ordinary contexts](workflow-visualization/issues/01-workflow-model.md) | research | ready-for-agent |
| [WF-02 — Make authored moves and spawns recoverable](workflow-visualization/issues/02-stage-entry-and-routing.md) | task | ready-for-agent |
| [WF-03 — Show context relationships and session movement](workflow-visualization/issues/03-live-workflow-map.md) | task | ready-for-agent |
| [WF-04 — Steer sessions through context-defined controls](workflow-visualization/issues/04-workflow-steering.md) | task | ready-for-agent |
| [WF-05 — Teach agents to compose and evolve contexts](workflow-visualization/issues/05-authoring-and-retention.md) | task | ready-for-agent |

## Effect daemon runtime

[Agreed direction and migration gate](effect-runtime/spec.md)

Expand Effect consistently through daemon orchestration, preserving plain
SDK/configuration/UI boundaries. First prove the complete remote supervisor:
finish adoption if it wins, otherwise remove Effect. No indefinite partial state.
Resolve this gate before substantial telemetry implementation.

| Ticket | Type | Status |
| --- | --- | --- |
| [EFF-01 — Convert the remote supervisor and decide adoption](effect-runtime/issues/01-supervisor-and-decision.md) | research | done |
| [EFF-02 — Establish daemon runtime ownership and integrate supervision](effect-runtime/issues/02-runtime-and-supervision.md) | task | done |
| [EFF-03 — Migrate context activation and managed work](effect-runtime/issues/03-context-lifetimes.md) | task | done |
| [EFF-04 — Migrate session, terminal and stream orchestration](effect-runtime/issues/04-session-and-stream-lifetimes.md) | task | ready-for-agent |
| [EFF-05 — Finish the chosen runtime model and remove transitional machinery](effect-runtime/issues/05-complete-runtime-decision.md) | task | ready-for-agent |
| [EFF-06 — An Effect-native pi client: the child as an acquired resource](effect-runtime/issues/06-effect-native-pi-client.md) | task | ready-for-agent |

## Technical telemetry

[Project context](telemetry/spec.md)

Latency, errors, resources and lifecycle diagnostics in real operation. Share
instrumentation with the performance suite and use its findings workflow.
Feature-usage analytics is outside the requested scope.

| Ticket | Type | Status |
| --- | --- | --- |
| [TEL-01 — Define shared signals and trace one complete interaction](telemetry/issues/01-contract-and-traced-interaction.md) | task | ready-for-agent |
| [TEL-02 — Instrument resources, queues, failures and lifecycle transitions](telemetry/issues/02-resource-and-lifecycle-signals.md) | task | ready-for-agent |
| [TEL-03 — Deliver configurable capture and diagnostic inspection](telemetry/issues/03-configurable-capture-and-inspection.md) | task | ready-for-agent |

## Configuration without forks

[Boundary audit and proposed solution](configuration/spec.md)

Users configure behavior and UI without changing Tend source. Contexts are
one possible configuration scope, not the required owner of every preference.

| Ticket | Type | Status |
| --- | --- | --- |
| [CFG-01 — Customize conversation presentation without a fork](configuration/issues/01-no-fork-configuration.md) | task | ready-for-agent |
| [CFG-02 — Make Pi extension interpretation configurable](configuration/issues/02-pi-extension-integrations.md) | task | ready-for-agent |
| [CFG-03 — Make agent guidance selectable and user-owned](configuration/issues/03-user-owned-guidance.md) | task | ready-for-agent |
| [CFG-04 — Respect authored names, navigation and attention](configuration/issues/04-authored-presentation-facts.md) | task | ready-for-agent |
| [CFG-06 — One time zone for every station, held by the daemon](configuration/issues/06-daemon-wide-time-zone.md) | task | needs-triage |

## Context authoring

[Motivation, existing foundations and proposed direction](context-authoring/spec.md)

Make contexts easier to design, adapt across surfaces and integrate with the
sidebar. Keep ordinary code and copy-owned templates; improve examples, preview
tools and author guidance for humans and the Context Builder agent.

| Ticket | Type | Status |
| --- | --- | --- |
| [CA-01 — Audit and measure context-authoring friction](context-authoring/issues/01-authoring-friction.md) | research | ready-for-agent |
| [CA-02 — Ship editable examples that fit Tend across surfaces](context-authoring/issues/02-editable-examples.md) | task | ready-for-agent |
| [CA-03 — Preview arbitrary contexts across layouts and states](context-authoring/issues/03-context-preview.md) | task | ready-for-agent |
| [CA-04 — Teach and verify context authoring for humans and agents](context-authoring/issues/04-authoring-guidance.md) | task | ready-for-agent |
| [CA-05 — A context's sections are born or refuse in their own words](context-authoring/issues/05-rules-not-ifs.md) | task | needs-triage |

## Context Builder

[Feature context](context-builder/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [CB-01 — Create a context through an agent session](context-builder/issues/01-context-builder.md) | task | ready-for-agent |
| [CB-02 — Let authorized workers create and immediately use contexts](context-builder/issues/02-worker-created-contexts.md) | task | ready-for-agent |

## Other agent programs

[Feature context](cli-first-citizen/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [AG-01 — Support a first agent program beyond Pi](cli-first-citizen/issues/01-first-non-pi-agent.md) | task | in-progress — PR #282 |
| [AG-02 — Run the Workers station on any program the menu offers](cli-first-citizen/issues/02-workers-on-any-program.md) | task | done |
| [AG-03 — Pick the agent program when a session starts](cli-first-citizen/issues/03-pick-agent-at-start.md) | feature | done |
| [AG-04 — A revive refusal names the real cause](cli-first-citizen/issues/04-revive-refusal-names-the-real-cause.md) | bug | done |

## Session sheets

[Feature context and design artifact](session-sheets/spec.md) ·
[Governing motivation: visual pairing](session-sheets/motivation.md)

Keep the human in the engineering conversation through the board, with code
and browser prototypes visible alongside it. Human code contributions and
agent skills that teach visual pairing are required parts of this work.

Fable 5.1 High builds the frontend, with Opus 5 High availability fallback.
[Both artifacts and the merged audit](research/2026-09-05-fable-design-audit.md) are implementation inputs.

| Ticket | Type | Status |
| --- | --- | --- |
| [SS-01 — Show and discuss files beside a session](session-sheets/issues/01-file-sheets.md) | task | ready-for-agent |
| [SS-02 — Highlight and comment on diffs](session-sheets/issues/02-diff-review.md) | task | ready-for-agent |
| [SS-03 — Show and inspect browser pages beside a session](session-sheets/issues/03-browser-sheets.md) | task | ready-for-agent |
| [SS-04 — Write code and discuss it through the board](session-sheets/issues/04-human-code-contributions.md) | task | ready-for-agent |
| [SS-05 — Teach and verify visual pairing through agent skills](session-sheets/issues/05-visual-pairing-skills.md) | task | needs-triage |

## The Worker desk

[Feature context](desk/spec.md) · [**Design record and build input**](desk/design.html)

The desk is peer regions you size and tuck, not four fixed panes behind a preset switcher. A file
opens without a board; the file is an editor whose selection raises a bubble; the agent's cue is a
mark in the file; and opening a Worker is pairing with it. Governed by
[visual pairing](session-sheets/motivation.md); the design record is self-contained and carries every
artboard.

| Ticket | Type | Status |
| --- | --- | --- |
| [DK-01 — Size and tuck the desk's regions; retire the layout presets](desk/issues/01-peer-regions.md) | task | ready-for-agent |
| [DK-02 — Open a file with no board, and give every region a door](desk/issues/02-open-a-region.md) | task | ready-for-agent |
| [DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark](desk/issues/03-file-surface.md) | task | built — evidence in ticket |
| [DK-04 — Drag a selection, or a whole file, onto the board](desk/issues/04-cards-are-a-drag.md) | task | built — evidence in ticket |
| [DK-05 — One destination from the Worker row, and the stage methods it deletes](desk/issues/05-one-destination.md) | task | ready-for-agent |
| [DK-06 — The desk on iPad, both orientations](desk/issues/06-ipad.md) | task | built — evidence in ticket |
| [DK-07 — One desk: the pairing contexts go, the Worker keeps it](desk/issues/07-one-desk.md) | task | built — evidence in ticket |
| [DK-08 — A new Worker opens as a conversation, and the desk remembers what you opened](desk/issues/08-the-desk-remembers.md) | task | ready-for-agent |
| [DK-09 — One way in: opening a session opens its desk, everywhere](desk/issues/09-one-way-in.md) | task | ready-for-human |
| [DK-10 — Half the desk's classes never compile](desk/issues/10-classes-that-never-compile.md) | task | built — evidence in ticket |
| [DK-11 — The row measures its own box](desk/issues/11-the-row-measures-itself.md) | task | built — evidence in ticket |
| [DK-12 — A card may name a file that is not on disk](desk/issues/12-a-card-can-name-what-is-not-there.md) | task | built — evidence in ticket |

## Whiteboard

[Feature context](whiteboard/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WB-01 — Start a session from a whiteboard shape](whiteboard/issues/01-spawn-from-shape.md) | task | ready-for-agent |
| [WB-02 — Place shapes relative to existing shapes](whiteboard/issues/02-relative-placement.md) | task | built — evidence in ticket |
| [WB-03 — Convert Mermaid diagrams into editable shapes](whiteboard/issues/03-mermaid-to-shapes.md) | task | built — evidence in ticket |
| [WB-04 — Pin file ranges onto a board](whiteboard/issues/04-file-evidence-cards.md) | task | ready-for-agent |
| [WB-05 — Pin browser snapshots onto a board](whiteboard/issues/05-page-evidence-cards.md) | task | needs-triage |
| [WB-06 — Editing a drawing through Mermaid, not only creating one with it](whiteboard/issues/06-mermaid-round-trip.md) | task | needs-triage |
| [WB-07 — The board helpers re-derive what the boards package already knows](whiteboard/issues/07-board-helper-reuse.md) | task | needs-triage |

## Workers collaboration

[Feature context](workers-collaboration/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WC-01 — Assess mailbox capacity for long-lived coordinators](workers-collaboration/issues/01-mailbox-capacity.md) | research | needs-info (excluded) |
| [WC-02 — Clarify delegation across contexts](workers-collaboration/issues/02-cross-context-delegation.md) | research | ready-for-agent |
| [WC-03 — Identify remaining live collaboration checks](workers-collaboration/issues/03-remaining-live-checks.md) | research | ready-for-agent |
| [WC-04 — Clarify agent mail and human conversation](workers-collaboration/issues/04-agent-mail-and-human-chat.md) | task | ready-for-agent |
| [WC-05 — A Worker's PR is self-reviewed before it is undrafted](workers-collaboration/issues/05-self-review-before-undraft.md) | feature | ready-for-agent |
| [WC-06 — A context draft's tests run before the press](workers-collaboration/issues/06-draft-tests-run-somewhere.md) | feature | ready-for-agent |
| [WC-07 — A hosted Worker's landReplacement is refused by the publication authority](workers-collaboration/issues/07-hosted-worker-landing-refused.md) | bug | ready-for-agent |
| [WC-08 — Every in-place context change carries a commit message and leaves a git-styled record](workers-collaboration/issues/08-context-change-record.md) | feature | ready-for-agent |
| [WC-09 — A Worker standing in a workflow node is away, not departed: sub-workers keep their supervisor and their node](workers-collaboration/issues/09-workflows-on-sub-workers.md) | bug | ready-for-agent |
| [WC-10 — A Worker gone between the glance and the read is a departure, not a naming failure on Workers' frame](workers-collaboration/issues/10-departed-worker-naming-frame.md) | bug | ready-for-agent |
| [WC-11 — A Worker's tool call in flight across a daemon restart wedges the session](workers-collaboration/issues/11-tool-call-lost-across-restart.md) | bug | ready-for-agent |
| [WC-12 — Queue mail still alarms after a Worker reported](workers-collaboration/issues/12-reported-by-mail-still-alarms.md) | bug | in-progress |
| [WC-13 — A replayed delegate request starts a second Worker](workers-collaboration/issues/13-delegate-request-replay-starts-a-second-worker.md) | bug | done |
| [WC-14 — PRs reads nothing from its process environment: `PRS_*` onto the station's declarations](workers-collaboration/issues/14-prs-variables-off-the-environment.md) | task | needs-triage |
| [WC-15 — The Workers gcloud sign-in and CFG-05 credentials: move it, or say why not](workers-collaboration/issues/15-gcloud-sign-in-and-credentials.md) | task | needs-triage |
| [WC-18 — Captured source resolves a code module beside settings.json](workers-collaboration/issues/18-captured-source-settings-ambiguous.md) | bug | ready-for-human |

## Inbox: human requests and replies

[Context-owned agent → human → agent interaction](human-requests/spec.md).
Inbox holds human attention and replies; Mail is agent-to-agent coordination.

| Ticket | Type | Status |
| --- | --- | --- |
| [HR-01 — Prove authored human requests and reliable replies](human-requests/issues/01-authored-request-reply.md) | task | ready-for-agent |
| [HR-02 — Resolve human requests across devices](human-requests/issues/02-requests-surface.md) | task | ready-for-agent |
| [HR-03 — Stop flooding the human inbox with action failures](human-requests/issues/03-inbox-action-failure-noise.md) | task | needs-triage |

## Desktop and mobile UX

[Feature context](ui-ux-audit-2026-09-04/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [UX-01 — Verify touch controls on mobile](ui-ux-audit-2026-09-04/issues/01-touch-targets.md) | task | ready-for-agent |
| [UX-02 — Verify composer and terminal with the software keyboard](ui-ux-audit-2026-09-04/issues/02-software-keyboard.md) | research | ready-for-agent |
| [UX-03 — Verify pairing, scanning and recovery](ui-ux-audit-2026-09-04/issues/03-pairing-recovery.md) | task | ready-for-agent |
| [UX-04 — Verify Home with empty and populated workspaces](ui-ux-audit-2026-09-04/issues/04-home-entry.md) | task | ready-for-agent |
| [UX-05 — Verify session identity in dense navigation](ui-ux-audit-2026-09-04/issues/05-dense-navigation.md) | task | ready-for-agent |
| [UX-06 — Verify process, activity and connection status](ui-ux-audit-2026-09-04/issues/06-status-clarity.md) | research | ready-for-agent |
| [UX-07 — Verify keyboard and assistive navigation](ui-ux-audit-2026-09-04/issues/07-keyboard-accessibility.md) | research | ready-for-agent |
| [UX-08 — Verify hierarchy, type scaling and contrast](ui-ux-audit-2026-09-04/issues/08-type-and-hierarchy.md) | task | ready-for-agent |
| [UX-09 — Recover visibly from a failed context view](ui-ux-audit-2026-09-04/issues/09-context-view-recovery.md) | task | ready-for-agent |
| [UX-10 — Make the wind-blown leaf Tend's shared loader](ui-ux-audit-2026-09-04/issues/10-leaf-loader.md) | task | ready-for-agent (paused by Brian 2026-09-14) |
| [UX-11 — Capture reusable Blender workflow learnings](ui-ux-audit-2026-09-04/issues/11-blender-workflow-learnings.md) | task | ready-for-agent (later) |
| [UX-19 — A refusal toast wraps to the screen](ui-ux-audit-2026-09-04/issues/19-refusal-toast-wraps.md) | bug | done |

## Performance

[Benchmark, load and stress-test project](performance/spec.md)

Build a repeatable performance suite that surfaces issues and improvements:
interaction benchmarks, load/stress scenarios, endurance/recovery and regression
reports feeding the backlog. No current slowdown is assumed; storage changes
depend on evidence. Effect adoption is tracked separately as a lifecycle and
consistency decision, with performance evidence required at its first gate.

| Ticket | Type | Status |
| --- | --- | --- |
| [PERF-01 — Build the benchmark harness and first end-to-end baseline](performance/issues/01-responsiveness-baseline.md) | task | ready-for-agent |
| [PERF-03 — Build configurable load and stress scenarios](performance/issues/03-load-and-stress.md) | task | ready-for-agent |
| [PERF-04 — Add soak and recovery testing](performance/issues/04-soak-and-recovery.md) | task | ready-for-agent |
| [PERF-05 — Report regressions and turn findings into backlog tickets](performance/issues/05-reports-and-findings.md) | task | ready-for-agent |
| [PERF-02 — Evaluate persistence growth and the case for SQLite](performance/issues/02-persistence-growth.md) | research | ready-for-agent |

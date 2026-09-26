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

**199 open tickets of 238 ticket files** (counted 2026-09-26 from `Status:`: 38 done, one wontfix; nine marked built still count as open until closed). **[Launch priorities](launch-priorities.md)** ranks what is agent-ready and closest to launch, updated 2026-09-16. EFF-01–03 are complete in [PR #1](https://github.com/brianjmeier/tend/pull/1). The [implementation passes](implementation-passes.md)
define sequencing and safe parallel work; the sections below group features. `needs-triage` means evaluate scope and priority;
`needs-info` means information from Brian is still needed. Readiness is being updated during the sweep. A ready research ticket authorizes
a bounded investigation; it does not claim its dependent feature is built. UX tickets combine outstanding audit hypotheses with assigned Fable implementation
proposals; the [design delivery map](research/2026-09-05-fable-design-audit.md) owns their coverage. WC-01 (mailbox capacity) is excluded by Brian; AG-01 (non-Pi support) was, and is now in progress in PR #282.

Use the [local issue conventions](../docs/agents/issue-tracker.md) and
[triage labels](../docs/agents/triage-labels.md). New ideas become tickets here;
completed work can be removed once its history is committed, as Brian requested.

## Board

[The project](board/spec.md) — Brian, 2026-09-23: "the board is meh and does not make me want to use it
as much." He made it a priority, in this order of pain: direct manipulation, agent drawings, then Apple
Pencil and ink. Filed from a four-part audit of main at `615df5b3` (videos and screenshots on desktop,
iPad touch and a CDP pen, in [board/evidence/](board/evidence/2026-09-23-audit/)). The spec orders the
tickets below, says which existing tickets each one absorbs or depends on (WB-01–11, ST-08, ST-09,
SDK-09, DK-04), and records the four now-answered questions BD-22, BD-29, BD-35 and BD-48. A same-day
review settled how the pen, fingers and mouse share the sheet (the spec's "One input model"), moved
BD-05, BD-10 and BD-23 earlier, and split the Pencil probe into a build (BD-42) and Brian's run (BD-52).
Brian's Mermaid ruling of the same day added BD-53–57: every Mermaid type renders on the board as a
diagram shape that keeps its source (BD-53), and ER, class, state and mindmap diagrams each get native
conversion (BD-54–57). BD-58 gives arrows and lines a head at each end and a dash, for class and ER
diagrams and for drawing by hand. Brian's follow-up rulings settled their three questions. They run
after the current waves and ahead of the rest of the board queue. BD-59, from PR #312, takes the long
task out of releasing a drag on a 384-shape board, where routing takes the time.
Brian's 2026-09-26 ruling replaces new opaque Mermaid insertion with native editable elements or a
specific refusal ([BD-60](board/issues/60-mermaid-native-only.md)); old BD-53 blocks remain readable
and get an explicit conversion path in [BD-61](board/issues/61-convert-existing-mermaid-shapes.md).

| Ticket | Type | Status |
| --- | --- | --- |
| [BD-01 — The visual harness mounts the app once](board/issues/01-harness-mounts-once.md) | bug | ready-for-agent |
| [BD-02 — One script proves a board change with a mouse, a finger and a Pencil](board/issues/02-board-proof-script.md) | task | ready-for-agent |
| [BD-03 — Tool letters switch tools; a keypress never replaces a shape's text](board/issues/03-tool-letters-switch-tools.md) | bug | ready-for-agent |
| [BD-04 — The board opens in Select; a still mouse or finger press picks, and a double-click edits, in any tool](board/issues/04-opens-in-select.md) | bug | ready-for-agent |
| [BD-05 — A drag re-renders what moved, not the whole board](board/issues/05-drag-renders-what-moved.md) | task | ready-for-agent |
| [BD-06 — Moving and resizing show the real shape, and its arrows follow every frame](board/issues/06-live-move-and-connectors.md) | bug | ready-for-agent |
| [BD-07 — Shift while resizing keeps the aspect ratio](board/issues/07-shift-resize-keeps-aspect.md) | bug | ready-for-agent |
| [BD-08 — Arrows can be re-pointed: endpoint handles and a bind-target highlight](board/issues/08-arrow-endpoint-handles.md) | task | done |
| [BD-09 — Snapping and alignment guides when moving, resizing and creating](board/issues/09-snapping-and-guides.md) | task | done |
| [BD-10 — Hit areas are measured in screen pixels, and handles are finger-sized](board/issues/10-hit-areas-in-screen-pixels.md) | bug | done |
| [BD-11 — A double-tap edits a shape's text on touch](board/issues/11-double-tap-edits.md) | bug | ready-for-agent |
| [BD-12 — The text editor selects its text, Enter adds a line, and a double-click on empty sheet writes text](board/issues/12-text-editor-keys.md) | task | ready-for-agent |
| [BD-13 — A Lasso tool selects by loop and drags what it selected](board/issues/13-lasso-selection.md) | task | ready-for-agent |
| [BD-14 — Marquee and hit tests stay linear in the number of shapes](board/issues/14-marquee-stays-linear.md) | task | ready-for-agent |
| [BD-15 — A burst of nudges is one undo step](board/issues/15-nudges-coalesce.md) | task | ready-for-agent |
| [BD-16 — Copy, cut and paste shapes, within a board and across boards](board/issues/16-clipboard.md) | task | ready-for-agent |
| [BD-17 — Alt-drag duplicates, and the bracket keys restack](board/issues/17-alt-drag-and-restack.md) | task | ready-for-agent |
| [BD-18 — A context menu on right-click and long-press](board/issues/18-context-menu.md) | task | ready-for-agent |
| [BD-19 — The shape under the pointer is outlined in Select](board/issues/19-hover-outline.md) | task | ready-for-agent |
| [BD-20 — The selection island is finger-sized on iPad and keeps clear of the board's own chrome](board/issues/20-island-touch-and-placement.md) | bug | ready-for-agent |
| [BD-21 — Keyboard zoom, and zoom presets that keep the view's centre](board/issues/21-keyboard-zoom-and-presets.md) | task | ready-for-agent |
| [BD-22 — Groups: should the board keep them?](board/issues/22-groups.md) | task | ready-for-agent |
| [BD-23 — A geometric scorecard gates agent drawings (the machine half of ST-09)](board/issues/23-drawing-scorecard.md) | task | done |
| [BD-24 — Every source node starts on the first rank, and a join sits below all its parents](board/issues/24-sources-on-first-rank.md) | bug | ready-for-agent |
| [BD-25 — Boxes are sized to their own labels, with compact gaps](board/issues/25-boxes-sized-to-labels.md) | task | ready-for-agent |
| [BD-26 — Parents sit centred over their children, and crossings are reduced](board/issues/26-layered-layout.md) | task | ready-for-agent |
| [BD-27 — Edge labels stay on their arrow and clear of each other](board/issues/27-edge-labels-on-their-arrow.md) | bug | ready-for-agent |
| [BD-28 — Arrows spread along a side and never share a trunk](board/issues/28-ports-and-separate-channels.md) | task | ready-for-agent |
| [BD-29 — An arrow keeps one connector style: flowchart arrows stay elbowed](board/issues/29-one-connector-style.md) | task | ready-for-agent |
| [BD-30 — The flowchart reader accepts the Mermaid agents actually write](board/issues/30-lenient-mermaid.md) | task | done |
| [BD-31 — "Beside" avoids every shape on the board, ink included](board/issues/31-beside-avoids-everything.md) | bug | ready-for-agent |
| [BD-32 — What an agent adds is revealed where the person is looking](board/issues/32-reveal-agent-additions.md) | task | ready-for-agent |
| [BD-33 — A long flow wraps into rows so a diagram reads at Fit](board/issues/33-wrap-long-flows.md) | task | ready-for-agent |
| [BD-34 — Board text measures real glyph widths and balances its lines](board/issues/34-real-glyph-widths.md) | task | ready-for-agent |
| [BD-35 — Box labels take a size](board/issues/35-box-label-sizes.md) | task | ready-for-agent |
| [BD-36 — The board guidance asks agents to check content, not repair layout, and flowcharts take a title](board/issues/36-guidance-checks-content.md) | task | ready-for-agent |
| [BD-37 — `subgraph … end` draws a titled frame around its nodes](board/issues/37-subgraph-frames.md) | task | ready-for-agent |
| [BD-38 — Revising a flowchart keeps the drawing's lines straight](board/issues/38-incremental-revision.md) | bug | ready-for-agent |
| [BD-39 — The file card looks the same in the agent's image and on the canvas](board/issues/39-one-file-card-face.md) | bug | ready-for-agent |
| [BD-40 — Board colours stay distinct in dark mode, and selection has its own colour](board/issues/40-distinct-board-colours.md) | bug | ready-for-agent |
| [BD-41 — Ink is drawn solid while the pen is down](board/issues/41-solid-ink.md) | bug | ready-for-agent |
| [BD-42 — A Pencil probe page reports what Safari gives the board](board/issues/42-pencil-device-probe.md) | task | done |
| [BD-43 — Wet ink is drawn outside React, from every coalesced sample](board/issues/43-wet-ink-layer.md) | task | ready-for-agent |
| [BD-44 — A resting palm never marks the sheet or pans it](board/issues/44-palm-rejection.md) | bug | ready-for-agent |
| [BD-45 — The Pencil keeps its own tool, and fingers navigate](board/issues/45-pen-keeps-its-tool.md) | task | ready-for-agent |
| [BD-46 — Safari cannot scroll, zoom or call out the page from the board's chrome](board/issues/46-safari-touch-safety.md) | bug | ready-for-agent |
| [BD-47 — The eraser catches a fast swipe and shows its reach](board/issues/47-eraser-sweeps.md) | bug | ready-for-agent |
| [BD-48 — Paths keep the pen's pressure per point](board/issues/48-pressure-per-point.md) | task | wontfix |
| [BD-49 — Ink renders as a smooth, variable-width outline on the canvas and in the agent's image](board/issues/49-variable-width-ink.md) | task | ready-for-agent |
| [BD-50 — Pencil hover shows the ink's colour and width, or the eraser's reach](board/issues/50-pencil-hover-mark.md) | task | ready-for-agent |
| [BD-51 — Agents read the person's ink by what it touches](board/issues/51-agents-read-ink.md) | task | ready-for-agent |
| [BD-52 — Brian runs the Pencil probe on his iPad, before and after the ink work](board/issues/52-pencil-probe-runs.md) | task | ready-for-human |
| [BD-53 — Every Mermaid diagram type renders on the board as one diagram shape](board/issues/53-mermaid-diagram-shapes.md) | task | done |
| [BD-54 — `erDiagram` converts to native shapes: entities are boxes and relationships are lines](board/issues/54-mermaid-er-native.md) | task | ready-for-agent |
| [BD-55 — `classDiagram` converts to native shapes: classes are boxes and relations are arrows](board/issues/55-mermaid-class-native.md) | task | ready-for-agent |
| [BD-56 — `stateDiagram-v2` converts to native shapes: states are boxes and transitions are arrows](board/issues/56-mermaid-state-native.md) | task | ready-for-agent |
| [BD-57 — `mindmap` converts to native shapes: nodes are boxes and branches are lines](board/issues/57-mermaid-mindmap-native.md) | task | ready-for-agent |
| [BD-58 — Arrows and lines take a head at each end and an optional dash](board/issues/58-arrow-ends-and-dash.md) | task | done |
| [BD-59 — Releasing a drag on a 384-shape board runs no long task](board/issues/59-release-without-long-task.md) | task | ready-for-agent |
| [BD-60 — Mermaid is an input language for editable Board shapes](board/issues/60-mermaid-native-only.md) | task | ready-for-agent |
| [BD-61 — Convert an existing Mermaid block into native elements explicitly](board/issues/61-convert-existing-mermaid-shapes.md) | task | ready-for-agent |
| [BD-62 — A sequence diagram becomes editable participants and messages](board/issues/62-mermaid-sequence-native.md) | task | ready-for-agent |
| [BD-63 — A connector can attach at an offset on a native shape](board/issues/63-bound-offset-anchors.md) | task | ready-for-agent |
| [BD-64 — Map every remaining Mermaid type to editable Board elements](board/issues/64-mermaid-native-coverage.md) | research | ready-for-agent |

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
| [WB-10 — `board.patch` to an unknown board id creates a board silently](whiteboard/issues/10-unknown-board-id-refuses.md) | bug | ready-for-agent |
| [WB-11 — An agent asked to place a shape beside another does not find `boardPlace`](whiteboard/issues/11-agents-find-board-placement.md) | bug | ready-for-agent |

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

# Backlog

[Approved scoped goal and definition of success](success.md)

[Autonomous delivery decisions and delegation rules](decisions.md)

[Full sweep: delivery constraints, decisions and execution plan](sweep.md)

One issue per file under `<feature>/issues/NN-slug.md`. Feature specs retain
context; this index links to the actionable tickets. Ticket files own status,
acceptance criteria, dependencies and open questions. Append discussion under
`Comments` and record the result when closing a ticket.

**52 open tickets: 50 remaining in this delivery, 2 excluded future candidates.** EFF-01–03 are complete in [PR #1](https://github.com/brianjmeier/tend/pull/1). The [implementation passes](implementation-passes.md)
define sequencing and safe parallel work; the sections below group features. `needs-triage` means evaluate scope and priority;
`needs-info` means information from Brian is still needed. Readiness is being updated during the sweep. A ready research ticket authorizes
a bounded investigation; it does not claim its dependent feature is built. UX tickets combine outstanding audit hypotheses with assigned Fable implementation
proposals; the [design delivery map](research/2026-09-05-fable-design-audit.md) owns their coverage. AG-01 (non-Pi support) and WC-01 (mailbox capacity) are excluded by Brian.

Use the [local issue conventions](../docs/agents/issue-tracker.md) and
[triage labels](../docs/agents/triage-labels.md). New ideas become tickets here;
completed work can be removed once its history is committed, as Brian requested.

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
| [AG-01 — Support a first agent program beyond Pi](cli-first-citizen/issues/01-first-non-pi-agent.md) | task | needs-triage (excluded) |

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
| [DK-03 — The file is an editor: a selection bubble, and the agent's cue as a mark](desk/issues/03-file-surface.md) | task | ready-for-agent |
| [DK-04 — Pin a code range by dragging it onto the board](desk/issues/04-pin-is-a-drag.md) | task | ready-for-agent |
| [DK-05 — One destination from the Worker row, and the stage methods it deletes](desk/issues/05-one-destination.md) | task | ready-for-agent |
| [DK-06 — The desk on iPad, both orientations](desk/issues/06-ipad.md) | task | needs-info |

## Whiteboard

[Feature context](whiteboard/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WB-01 — Start a session from a whiteboard shape](whiteboard/issues/01-spawn-from-shape.md) | task | ready-for-agent |
| [WB-02 — Place shapes relative to existing shapes](whiteboard/issues/02-relative-placement.md) | task | ready-for-agent |
| [WB-03 — Convert Mermaid diagrams into editable shapes](whiteboard/issues/03-mermaid-to-shapes.md) | task | ready-for-agent |
| [WB-04 — Pin file ranges onto a board](whiteboard/issues/04-file-evidence-cards.md) | task | ready-for-agent |
| [WB-05 — Pin browser snapshots onto a board](whiteboard/issues/05-page-evidence-cards.md) | task | needs-triage |

## Workers collaboration

[Feature context](workers-collaboration/spec.md)

| Ticket | Type | Status |
| --- | --- | --- |
| [WC-01 — Assess mailbox capacity for long-lived coordinators](workers-collaboration/issues/01-mailbox-capacity.md) | research | needs-info (excluded) |
| [WC-02 — Clarify delegation across contexts](workers-collaboration/issues/02-cross-context-delegation.md) | research | ready-for-agent |
| [WC-03 — Identify remaining live collaboration checks](workers-collaboration/issues/03-remaining-live-checks.md) | research | ready-for-agent |
| [WC-04 — Clarify agent mail and human conversation](workers-collaboration/issues/04-agent-mail-and-human-chat.md) | task | ready-for-agent |

## Inbox: human requests and replies

[Context-owned agent → human → agent interaction](human-requests/spec.md).
Inbox holds human attention and replies; Mail is agent-to-agent coordination.

| Ticket | Type | Status |
| --- | --- | --- |
| [HR-01 — Prove authored human requests and reliable replies](human-requests/issues/01-authored-request-reply.md) | task | ready-for-agent |
| [HR-02 — Resolve human requests across devices](human-requests/issues/02-requests-surface.md) | task | ready-for-agent |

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
| [UX-10 — Make the wind-blown leaf Tend's shared loader](ui-ux-audit-2026-09-04/issues/10-leaf-loader.md) | task | ready-for-agent |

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

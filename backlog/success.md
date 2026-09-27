# Approved scoped goal and definition of success

**Status: approved by Brian, 2026-09-05; delivery goal started after his good-night signal.**
Existing approved decisions remain in [decisions.md](decisions.md).

## Goal

Deliver the retained Tend backlog as an integrated, configurable visual pairing
experience: implement the required behavior, complete the bounded research,
verify the supported surfaces, and merge traceable reviewed slices into Tend.
The result is ready for Brian's acceptance testing in an isolated build, with
reproducible evidence and an explicit handoff. It does not replace the installed
daily driver or publish a release.

## Fixed scope and finish line

- Scope is the **55 tickets at checkpoint `66d01898`, with 53 retained and
  AG-01/WC-01 excluded**, clarified by this success sweep. AG-01 is
  no longer excluded (2026-09-23): Lane 0 (Brian, 2026-09-16) made it named P0 work, and Claude Code, Codex and OpenCode ship in PR #282. All 42 final Fable
  proposals and earlier Files/Editor/Browser/Board Cards work are included.
- Each retained ticket satisfies its detailed acceptance criteria and the
  completion proof below. Research can select a no-change outcome with evidence;
  it cannot close a required user behavior merely by describing the missing work.
- EFF-02–04 may close as **inapplicable** only if the documented EFF-01 comparison
  selects removal. EFF-05 must then complete removal. A checkpointed prototype
  is neither the decision nor the finished runtime migration.
- New discoveries are classified: fix failures of this scope and required checks;
  record nonblocking improvements separately. Do not recursively turn every
  possible improvement into an additional completion gate or remove required
  behavior without Brian's decision.
- Additional SDK verbs still need explicit approval. If a proof reveals that
  need while Brian is away, preserve the proposal and continue independent work;
  do not claim the dependent feature complete.

## Demonstrations that make the delivery real

| Scenario | Success the human can observe |
| --- | --- |
| Configuration without forks | Replace chat presentation, one Pi extension convention, agent guidance and authored navigation using public editable source; no Tend source patch or mandatory context-wide policy is needed. |
| Context creation | Start from empty Home, build/preview/customize a context and use it. Separately, a devbox worker creates a context on demand through the approved Mac publication path, hot-reloads it and uses it immediately. |
| Same-session continuation | A worker opens a test PR in Tend, moves into an ordinary PRs context with identity/conversation intact, and responds to controlled review feedback through that context's tools. |
| Chunked work | Authored tools create separate chunk workers, expose their purposes/models/progress and collect results; the human can inspect and steer. No core workflow/run object exists. |
| Steering and recovery | An authored Pause interrupts active turns immediately, stops work admission it controls and reports incomplete interruption honestly. Reload/reconnect/retry does not invent completion or duplicate resource-creating work. |
| Visual engineering pairing | Keep the board available while showing a file and browser prototype; select code/page evidence, submit batched diff comments, edit a real file with LSP support, and see the agent incorporate that contribution. |
| Human attention | An agent asks for input through a context tool; the asking session's row or card keeps the unresolved request even when seen; a later answer survives reconnect/restart and has one accepted result. Mail remains agent-to-agent. *(Amended 2026-09-23: there is no Inbox; see [IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md).)* |
| Design and motion | Fable's 42 proposals are implemented with matched visual evidence. Generic waits use the wind leaf, including phone startup, reduced motion, compact controls and honest completion; editable source and Lottie are supplied. |
| Runtime and diagnostics | One completed runtime ownership decision, bounded cleanup and useful local technical telemetry. A delay/failure can be followed from interaction to visible result without collecting prompts/code/board contents. |
| Performance project | A reproducible benchmark/load/stress/soak suite detects a controlled slowdown, reports capacity/recovery and resource trends, and demonstrates before/after evidence for warranted fixes. No slowdown must be invented to call the audit successful. |

## Evidence and quality gate

Brian clarified during delivery that Fable writing frontend code is the fixed
model requirement; other backend/model/cleanup tool choices may remain flexible.
Respect approval decisions and continue authorized work instead of contesting
blocked tooling. The workflow below remains the preferred process, rather than
a reason to stop over an unavailable cleanup provider. Functional acceptance,
verification, and truthful evidence still define completion.

Brian explicitly authorized exporting source to Claude in general on 2026-09-05.
This standing authorization applies to subsequent Claude cleanup and review
runs; completed cleanup passes are not repeated merely because authorization
changed. It does not authorize exporting credentials or private runtime data.

For each implementation slice, keep a short completion record: ticket IDs,
changed behavior, consequential D-number decisions, commands/results, scenario
or visual evidence, remaining limitations, independent reviewer and merged PR.
Use shared evidence across related tickets rather than running identical demos
or writing duplicate reports. PRs provide traceability, not extra ceremony.

Build → one Claude Code `/simplify` pass → inspect changes and rerun affected checks →
Fable visual signoff where applicable → independent Astra Medium review of the
final code → resolve substantive findings and required checks → merge Tend PR.
An explicitly recorded equivalent applies only if `/simplify` is unavailable.
Correctness and meaningful maintainability issues block; cosmetic nits and
speculative abstractions do not. Scope frozen at this checkpoint is a finite
project, not a promise of perfect software.

Brian requires PR integration by **rebase**, as clarified on 2026-09-05. Apply
the review and verification gates above before rebasing each PR into its base.

Brian clarified on 2026-09-05 that `/simplify` is one cleanup pass followed by
our review, not an approval mechanism or a loop until no changes are suggested.
He also requires self-contained integration tests with explicit dependency
injection at external boundaries: no private setup dependency, module mocking,
spies, or global test substitutions. Real-provider checks remain separate.

Brian added a final whole-suite test quality and production-testability audit on
2026-09-05. Execute [pass 6](implementation-passes.md#pass-6--final-whole-suite-test-quality-and-testability-audit)
**last**, after feature/integration/performance work and before final handoff.
Review all repository-owned tests, remove unnecessary or implementation-coupled
tests, retain high coverage of behavior that matters, and refactor hard-to-test
production code instead of cheating on tests. The audit report, meaningful
coverage evidence, independent review and passing final checks are additional
completion requirements; the original 53-ticket scope remains intact.

Final integrated gates: plain `bun test`, `bun run check-types`,
`bun run check-deps`, desktop/mobile/sidecar builds, and applicable Cargo tests
and native builds. Fix required failures even when they predate a slice.
Tests cover admitted operations, resource ownership and failure/recovery, not
just mocks that repeat implementation details. An isolated test seam may simulate
external PR feedback or agent timing; real Pi and actual supported-host paths
also receive explicit integration coverage.

## Approved device and handoff boundary

Verify desktop, phone and iPad, light/dark, narrow containers, touch/keyboard,
focus/selection and relevant native behavior. UI geometry can differ; capabilities
must remain available, and context execution stays on daemon machines. Browser
resizing does not count as native keyboard/camera/accessibility evidence.

Phone and iPad emulators/simulators are required verification targets, alongside
desktop. Use isolated builds and automate their actual interactions. Native
Android coverage retained in UX tickets uses an emulator where applicable.
The proposed goal includes all repository, build, emulator and accessible-host
checks we can perform. A missing harness or a broken automated test is work to
resolve, not a waiver. A genuinely physical/human-only check (for example Brian's
physical iPad camera/QR check) may remain in a precisely identified acceptance
checklist with steps and expected result. Mark it **not run**, never passed.
No other feature or correctness gap is silently deferred under that exception.
If required native execution is unavailable beyond this physical-only boundary,
report the goal as blocked/partially verified rather than complete.

Final handoff includes merged PRs, an isolated runnable build/start procedure,
a short scenario walkthrough, decisions made, test/visual/performance reports,
and the explicit physical acceptance checklist. No daily-driver replacement,
release, unrelated repository change or claim of subjective human satisfaction
is part of this goal. Brian approved this acceptance boundary on 2026-09-05.

## Control of the overnight run

The complete retained backlog is the delivery target, not a guaranteed one-night
estimate. Progress follows dependency order and ends in coherent verified slices.
If Brian returns before all slices finish, report exactly what is merged, what
is tested but awaiting review, what is in progress and what is blocked. Never
redefine the goal as merely having touched every ticket.

- At most **two implementation assignments** at a time: typically one Astra
  Medium backend owner and one Fable High frontend owner. The lead coordinates,
  reviews integration and runs shared checks. Independent PR review is a bounded
  separate role; do not multiply implementers to fill every available slot.
- Start with the runtime/primitive proofs and shared kit/loader work. Dependent
  UI, context and workflow slices use settled interfaces. Consolidate shared-file
  changes under one owner; no competing Shell, protocol or runtime rewrites.
- Delegate one coherent vertical slice or proof, not an entire unbounded feature
  family. Each assignment carries the contract below and returns to the lead
  before adding scope or handing work to further implementers.
- A research spike has a concrete question, comparison and stopping condition.
  Record progress or an obstacle after roughly 30 minutes of sustained work;
  after two failed attempts at the same approach, reassess with the lead before
  repeating or raising model effort. Do not abandon required fixes merely to meet
  a timer, and do not hide a failed approach behind more concurrent work.
- Finish and review usable slices as they become ready; related tickets may share
  a PR. Do not launch all 53 tickets and leave a large unreviewed working tree.
  Keep checkpoints and evidence sufficient to resume interrupted work safely.
- Brian supplied the broad implementation start signal on 2026-09-05. Quota waits preserve
  the precise assignment and follow the recorded wakeup rules; no silent model
  fallback to bypass a limit. Any failed wakeup creation is reported honestly.

## Assignment template for Astra and Fable

Every assignment must specify:

1. **Scope:** exact ticket IDs and completion proofs, required inputs/dependencies,
   files owned, shared interfaces to preserve and explicit exclusions.
2. **Result:** the observable before/after behavior or bounded research decision;
   scenario fixtures and expected failure/recovery behavior.
3. **Verification:** concrete tests/commands and emulator targets. Frontend work
   names the artifact proposal IDs, matching comparison states and moving playback
   where applicable; Fable's visual evidence and Codex's code checks are separate.
4. **Stop and report:** complete the defined slice, or return a concrete blocker,
   failed proof or additional capability need. No speculative extra features,
   independent SDK expansion, installs/deployments or unrelated repo mutations.
5. **Handoff:** changed paths, decisions, checks actually run, remaining gaps and
   reviewable diff. `/simplify`, final checks and independent Astra Medium review
   precede a merge; the lead records the outcome in tickets and PRs.

The first supervisor assignment remains a comparison, not permission to migrate
all runtime owners. Fable's first shared-system assignment owns its assigned
TDA cards and direct consumers, not the whole Shell or all 42 proposals at once.
Both are measured against their specific completion proofs in the map below.

## Bounded engineering choices

- WB-02: `below` and `rightOf`, explicit gap/alignment and board revision;
  ordinary geometry, no layout engine or automatic rearrangement.
- WB-03: flowcharts with labeled nodes, directed edges, branches and cycles.
  Reject other diagram families/unsupported syntax before mutation. Native
  editing is required; Mermaid text round-tripping is not.
- WB-05: viewport and selected-element captures. Full-page stitching is a
  follow-up, not required for this first evidence-card delivery.
- SS-04: prove TypeScript/TSX LSP completion with configured language servers;
  other text remains readable/editable with an honest unsupported-language state.
  No debugger, terminal IDE suite or guarantee of every LSP server.
- Browser: prove a development preview and an authenticated website fixture
  with realistic embedding restrictions, persistent isolated identity, picking,
  shared human/agent state and recovery. Do not promise every website, DRM,
  CAPTCHA or third-party authentication policy will work.
- Authoring: repeat the same Shells plus PR/chunk tasks before/after. Success
  removes the reproduced need for private-source patches/workarounds and supplies
  a public recipe for each retained blocker. Report time/iterations without
  inventing a universal percentage productivity improvement.
- Runtime: freeze the real orchestration-owner inventory during EFF-01 and
  account for each in EFF-05. Pure data transforms remain ordinary TypeScript.
- Performance: build the complete harness **after features**. Early Effect or
  telemetry probes remain narrow correctness/overhead checks. Use three baseline
  repetitions, at least 100 measured events for repeated input/switch probes,
  a quick 10-minute soak and an extended two-hour soak. Fix workloads, seeds,
  host details, safe stress ceilings, abort conditions and calibrated budgets
  in a manifest before each comparison. Changing a budget needs an explanation,
  not merely a failing result. End ramps at the violation or safe ceiling;
  no unbounded stress run. Re-run affected scenarios after fixes.
- Initial latency targets are calibration candidates, not universal promises.
  Fix supported-workload correctness failures and material regressions; record
  nonblocking optimization opportunities and extreme-stress limits. A major
  production storage migration remains outside PERF-02's audit scope.

## Ticket completion map

Each row is a concrete closure check alongside the ticket's detailed criteria
and the shared evidence gate above. This table is an acceptance map, not a claim
that any ticket has been completed.

| Ticket | Completion proof |
| --- | --- |
| [AG-01](cli-first-citizen/issues/01-first-non-pi-agent.md) | No longer excluded (2026-09-23; PR #282). Claude Code, Codex and OpenCode each: selected and documented on the conversation surface; a live run in which the program discovers and invokes permitted Tend operations and an out-of-scope operation is refused with authorship stamped (the ticket's criteria 2–3, still owed on a real binary); setup and lifecycle documented. |
| [CA-01](context-authoring/issues/01-authoring-friction.md) | Record reproducible Shells and PR/chunk authoring tasks, their corrective iterations/private-source lookups, and the concrete defects/recipes owned by CA-02–04. |
| [CA-02](context-authoring/issues/02-editable-examples.md) | Copy and deliberately customize the shipped examples; region, desk, sidebar and actions work at narrow/large sizes, user edits survive reload, and all six assigned Fable context proposals pass. |
| [CA-03](context-authoring/issues/03-context-preview.md) | Preview an arbitrary newly named context from explicit source and fixtures through the real compiler, with theme/container/state controls, actionable errors and no live action side effects. |
| [CA-04](context-authoring/issues/04-authoring-guidance.md) | A UI-driven authoring run and an ordinary Pi session using the shipped editable guidance complete the CA-01 tasks without private Tend source patches; compare and address the recorded authoring friction. |
| [CB-01](context-builder/issues/01-context-builder.md) | From a zero-context Home, start an ordinary takeable builder, create and preview editable source, activate it and use its behavior from each device class. |
| [CB-02](context-builder/issues/02-worker-created-contexts.md) | An authorized devbox worker creates a nonexistent context, publishes through the Mac, observes real activation, then moves/spawns into it; retries, hot reload, denied tool scope and offline Mac behave correctly. |
| [CFG-01](configuration/issues/01-no-fork-configuration.md) | Default and custom footer/loading/conversation presentation use the same public interface; switching customization preserves streaming, drafts and requests, and the eight assigned Fable conversation proposals work. |
| [CFG-02](configuration/issues/02-pi-extension-integrations.md) | Two configured Pi extension conventions plus unknown-data fallback work without private UI imports or core name guessing; out-of-order, cancelled and reconnected replies retain exact correlation. |
| [CFG-03](configuration/issues/03-user-owned-guidance.md) | Select default/custom agent guidance, verify what Pi actually loaded, preserve authored files across launch/reload, and show non-Tend Pi remains unaffected. |
| [CFG-04](configuration/issues/04-authored-presentation-facts.md) | Literal names, authored ordering and explicit attention survive old-state migration and projector failures; no core PR/worker inference remains in the audited paths. |
| [EFF-01](effect-runtime/issues/01-supervisor-and-decision.md) | Compare the complete supervisor implementations with preserved behavior and real resource drain; record measured tradeoffs and the independent adoption/removal decision in architecture docs. |
| [EFF-02](effect-runtime/issues/02-runtime-and-supervision.md) | If adoption wins, one daemon runtime owns startup, rollback, admission closure and ordered shutdown, including discovery/subprocess cleanup; otherwise record this slice as inapplicable. |
| [EFF-03](effect-runtime/issues/03-context-lifetimes.md) | If adoption wins, activation/loops/managed work use that runtime while synchronous admission, bounded exactly-once teardown and plain async author APIs pass; otherwise record inapplicable. |
| [EFF-04](effect-runtime/issues/04-session-and-stream-lifetimes.md) | If adoption wins, the four named remote/session/conversation/wait-and-attachment owner groups use the runtime with tested resource cancellation, custody, ordering and recovery; otherwise record inapplicable. |
| [EFF-05](effect-runtime/issues/05-complete-runtime-decision.md) | Finish adoption or removal across the recorded owner inventory, remove transitional paths and unused dependencies, and pass behavior/type/boundary and matched lifecycle checks. |
| [HR-01](human-requests/issues/01-authored-request-reply.md) | Two context-defined request meanings complete tool → durable record → human reply → correlated result, including long waits, reload/restart and competing replies, without Mail or a request-specific core policy. |
| [HR-02](human-requests/issues/02-requests-surface.md) | On every device class, seeing a request where it appears leaves it unresolved; submitting its authored reply settles once, survives reconnect and displays honest stale/unavailable/delivery states. *(Amended 2026-09-23: no Inbox.)* |
| [PERF-01](performance/issues/01-responsiveness-baseline.md) | After features, repeat the release-like end-to-end interaction matrix with manifests, distributions and cleanup; a controlled disposable slowdown is detected. |
| [PERF-02](performance/issues/02-persistence-growth.md) | Matched persistence-growth workloads yield an evidenced retain/improve/migration-proposal decision and regression workload; any prototype preserves durability and no production database migration is implied. |
| [PERF-03](performance/issues/03-load-and-stress.md) | Seeded load/stress ramps report responsiveness, throughput, queues, resources and correctness until the first violation or declared safe ceiling, then verify recovery. |
| [PERF-04](performance/issues/04-soak-and-recovery.md) | Run bounded short and extended soak profiles with lifecycle churn and interruptions; accepted work, drafts and requests survive, state reconverges and resource trends/cleanup are recorded. |
| [PERF-05](performance/issues/05-reports-and-findings.md) | Local/CI reports distinguish injected regressions from noise, deduplicate findings and verify completed fixes with matched before/after runs; finding no real defect is a valid outcome. |
| [SS-01](session-sheets/issues/01-file-sheets.md) | Human and agent reveal local/remote files beside the board, inspect exact ranges and send the intended selection while focus, configured roots and stale/missing-source handling remain correct. |
| [SS-02](session-sheets/issues/02-diff-review.md) | Collect, edit and submit a multi-file/multi-hunk review once to chat with exact revision/side/range anchors; drafts survive reconnect and comments never silently relocate or mutate Git. |
| [SS-03](session-sheets/issues/03-browser-sheets.md) | Interact with a remote prototype and an isolated signed-in site while the board stays available; navigation, element picking, visible agent activity, human input priority and reconnect work across devices. |
| [SS-04](session-sheets/issues/04-human-code-contributions.md) | Edit and save a real file with syntax highlighting and daemon-side LSP completion, refuse stale-version writes, preserve unsaved work, and share exact human code with the agent from each device class. |
| [SS-05](session-sheets/issues/05-visual-pairing-skills.md) | An actual Pi session with the shipped selectable skills completes board discussion → browser prototype → code/diff feedback → human code contribution → revision, preserving focus and evidence identity. |
| [TEL-01](telemetry/issues/01-contract-and-traced-interaction.md) | Trace a rename from device input through authorization, durable commit and visible revision in the local viewer; injected delay/failure is attributable without collecting application content. |
| [TEL-02](telemetry/issues/02-resource-and-lifecycle-signals.md) | Queue/commit/stream/activation/reconnect/process signals match controlled counts and lifecycle transitions, with bounded resources and declared unsupported measurements. |
| [TEL-03](telemetry/issues/03-configurable-capture-and-inspection.md) | Disabled/normal/diagnostic capture and authenticated cross-device local inspection work with enforced retention/queue limits, readable exports and no behavioral dependency on an available sink. |
| [UX-01](ui-ux-audit-2026-09-04/issues/01-touch-targets.md) | Assigned phone/board control proposals work with measured non-overlapping hit targets and verified edge taps, names and drawing access. |
| [UX-02](ui-ux-audit-2026-09-04/issues/02-software-keyboard.md) | Native composer/terminal keyboard show/hide, rotation, multiline editing, scrolling and control-key access preserve drafts and visible input; reproduced failures are fixed. |
| [UX-03](ui-ux-audit-2026-09-04/issues/03-pairing-recovery.md) | Connections settings and code/scan/cancel/denial/expiry/reconnect journeys preserve input and recover correctly; physical-camera evidence is identified separately. |
| [UX-04](ui-ux-audit-2026-09-04/issues/04-home-entry.md) | Zero/one/many-context Home plus Machines/Contexts settings provide truthful open/create/manage routes; no context is required to reach the builder. |
| [UX-05](ui-ux-audit-2026-09-04/issues/05-dense-navigation.md) | Find, open and return to a specific long-named session through dense rail/search/menus/history; complete identity and related work remain accessible on touch and keyboard. |
| [UX-06](ui-ux-audit-2026-09-04/issues/06-status-clarity.md) | Controlled process, authored-activity, view-failure and disconnect transitions remain distinguishable across list/detail without false completion or invented workflow meaning. |
| [UX-07](ui-ux-audit-2026-09-04/issues/07-keyboard-accessibility.md) | Keyboard-only navigation/takeover/menus/settings/archive and representative assistive flows have usable focus, names, order and pointer-free access; required failures are repaired. |
| [UX-08](ui-ux-audit-2026-09-04/issues/08-type-and-hierarchy.md) | All nine assigned shared-system proposals pass matching light/dark/enlarged-text comparisons and measured contrast; legacy-token migration preserves copy-owned example compatibility. |
| [UX-09](ui-ux-audit-2026-09-04/issues/09-context-view-recovery.md) | Failed render/import/build and recovery show the final header cues, retain usable sessions/fallback, ignore stale failures and recover without unrelated restarts or lost focus. |
| [UX-10](ui-ux-audit-2026-09-04/issues/10-leaf-loader.md) | Account for all 31 loader sites, migrate 24 waits, preserve seven non-loaders, deliver editable motion/Lottie and demonstrate correct small-size, reduced-motion and completion behavior. |
| [WB-01](whiteboard/issues/01-spawn-from-shape.md) | Select a shape, invoke an allowed authored intake, spawn/link/open the session; cancellation/refusal preserves the drawing on all supported board surfaces. |
| [WB-02](whiteboard/issues/02-relative-placement.md) | The optional below/rightOf helper resolves explicit gap/alignment into normal geometry and refuses missing/stale anchors without partial edits or moving unrelated shapes. |
| [WB-03](whiteboard/issues/03-mermaid-to-shapes.md) | Documented flowcharts with labeled nodes, directed edges, branches and cycles become independently editable shapes; unsupported syntax fails before board mutation. |
| [WB-04](whiteboard/issues/04-file-evidence-cards.md) | Pin an exact file excerpt, connect/discuss/reopen it, retain it through edits/offline/reload and explicitly refresh only an unambiguous source revision. |
| [WB-05](whiteboard/issues/05-page-evidence-cards.md) | Pin a frozen viewport or selected-element image with source identity; live navigation, session end and temporary source loss do not erase retained board evidence. |
| WC-01 (closed 2026-09-23) | Excluded: preserve existing bounded mail behavior; no capacity, drain, deletion or archival expansion. |
| [WC-02](workers-collaboration/issues/02-cross-context-delegation.md) | Both authored move/spawn scenarios preserve cross-context custody under concurrent delegation, reload and interrupted updates; required gaps are fixed by their implementation owners. |
| [WC-03](workers-collaboration/issues/03-remaining-live-checks.md) | Execute retained real-Pi tool discovery/scope-after-move, model configuration, guidance/review and non-Tend coexistence checks; fix failures affecting required behavior. |
| [WC-04](workers-collaboration/issues/04-agent-mail-and-human-chat.md) | Mail is inspectable agent coordination and human discussion/diff reviews use chat, preserving mail order, wakeup, stamped origin and scope across devices. |
| [WF-01](workflow-visualization/issues/01-workflow-model.md) | Both editable PR-continuation and chunked-build examples run through public context tools, including a destination created on demand; no core workflow model is introduced. |
| [WF-02](workflow-visualization/issues/02-stage-entry-and-routing.md) | Interrupted/repeated move, spawn and destination setup recover honestly without duplicate work, lost identity or changed machine/resource custody. |
| [WF-03](workflow-visualization/issues/03-live-workflow-map.md) | The authored board/view and accessible list show saved contexts, actual sessions, supplied relationships/model/activity and dynamic creation without guessing routes from code. |
| [WF-04](workflow-visualization/issues/04-workflow-steering.md) | Context-defined pause immediately interrupts active turns and prevents further admission it controls; resume/redirection/model/assignment edits obey that context and show partial failure truthfully. |
| [WF-05](workflow-visualization/issues/05-authoring-and-retention.md) | An ordinary authorized worker using editable skills creates, explains, revises and retains/removes contexts through the same builder/preview path; a context without the action exposes no such tool. |

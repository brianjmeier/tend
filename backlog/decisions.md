# Delivery decisions

Brian authorized implementation of the retained backlog on 2026-09-05, with
coherent, reversible choices recorded here instead of stopping for routine
questions. This log complements the [product decisions](sweep.md),
[implementation passes](implementation-passes.md), and
[product contract](../docs/rebuild-plan.md). It does not claim unbuilt work is done.

## Working agreement

- Latest clarification, 2026-09-05: **Fable writes all frontend code.** This is
  the fixed model requirement. Other backend/model/cleanup tooling choices can
  stay flexible; respect approval decisions and continue available authorized
  work instead of repeatedly contesting a denied workflow. Preserve functional
  acceptance and honest verification. This supersedes stricter model/cleanup
  wording in the earlier delivery workflow below.
- Proceed through all 53 retained tickets; WC-01 remains excluded. AG-01 was
  excluded here and is no longer excluded (2026-09-23): Lane 0 (Brian, 2026-09-16) made it named P0 work, and Claude Code, Codex and OpenCode ship in PR #282.
  Research tickets close with evidence and a decision; implementation tickets
  close only after their required behavior and verification are complete.
- Choose the simplest implementation consistent with Tend's principles. Record
  consequential choices, rationale, evidence and revisions here. A failed proof
  is reason to revise the choice, not preserve it for consistency's sake.
- Ask about a genuinely new SDK verb before adding it. `tend.contexts.load`
  and remote source design A are already approved. Do not manufacture a privileged
  endpoint or mandatory workflow framework to sidestep that boundary.
- Existing installed configuration and daily-driver installs remain outside this
  implementation. Work in repository-owned fixtures and isolated test state.
  Coordinate shared files and preserve concurrent work. Tend-only branch pushes,
  PRs and reviewed merges are authorized under D-19; other repositories and
  releases/deployments are not authorized by that exception.

## Confirmed constraints

| ID | Decision | Rationale / reference |
| --- | --- | --- |
| D-01 | Contexts define workflow meaning and agent powers through authored actions/tools. No Tend workflow/run/stage model. | Powerful contained primitives; configuration over forks. Both same-session PR continuation and spawned chunk workers are acceptance scenarios. |
| D-02 | Plain async/await and editable React on the authoring surface; Effect inside real daemon lifecycle owners. | Keep user configuration understandable. EFF-01 proves adoption before expanding; removal remains the fallback if the complete comparison fails. |
| D-03 | Ephemeral contexts use approved `contexts.load`, including devbox source → Mac canonical publication → normal deployment. | One source authority, immediate usable creation, honest offline failure. See [approved primitive](context-builder/primitive-proposal.md). |
| D-04 | Fable writes all frontend code; this is Brian's fixed model requirement. Codex verifies code, integration and behavior. | Latest clarification removes the earlier frontend model fallback. [All 42 proposals and earlier explorations](research/2026-09-05-fable-design-audit.md); artifact detail stays in the artifact. |
| D-05 | Board-visible pairing, real file editing/LSP, batched diff comments, frozen evidence with explicit refresh, focus-preserving agent reveal. | Human and agent communicate engineering visually; no snippets or Accept/Reject Git mutations. |
| D-06 | Inbox is agent → human attention → response; Mail is agent ↔ agent. Context code chooses meaning, expiry and response behavior. | Read state is separate from resolution; no automatic policy inferred from text or draw. |
| D-07 | Equivalent phone/iPad/desktop capabilities; actual native and input evidence required where relevant. | A responsive screenshot does not prove keyboard, camera, browser or remote-machine behavior. |
| D-08 | Technical telemetry with a local viewer; broad benchmark/load/stress/soak and resulting optimization run last. | Diagnose the completed product; retain bounded resource use and basic responsiveness throughout. |
| D-09 | Default delegated Codex work to Astra Medium; increase to High only after observed shortcomings, recording the reason. Other suitable available models are allowed. | Brian adopted [Keyan Zhang's guidance](https://x.com/keyanzhang/status/2096057707275161724) on 2026-09-05. Do not inherit Ultra by default or treat long duration alone as a reason to escalate. D-04 still governs frontend work. |
| D-10 | Claude five-hour limit pauses frontend work and schedules a reset-time wakeup; Codex reset credit is authorized at ≤5% remaining. | Preserve session/checkpoint and work elsewhere or idle; no quota bypass through fallback. See [operating rules](sweep.md). |

## PR and merge policy — D-19

Brian explicitly authorized Codex or Fable to push implementation branches and
open PRs **only in the Tend repository**, on 2026-09-05. Verify the repository
remote before any GitHub mutation. Use the shared PR tooling and normal branch
workflow; do not force-push or merge unrelated concurrent work.

Brian clarified on 2026-09-05 that PRs should use **rebase-and-merge**, not merge
commits. Apply that strategy to subsequent PRs; PR #1 had already completed its
merge immediately before this instruction. Keep the independent review and
verification gates, and record reviews and addressed findings on GitHub for
traceability. Brian explicitly authorized posting that review record.

PRs primarily provide **traceability** across this large delivery. Group related
changes into coherent, reviewable slices; do not force one PR per ticket or one
PR per file. Each description links the covered backlog tickets, relevant
D-number decisions and actual verification, and states the resulting behavior.
Record merged PR links in the covered tickets so the delivery can be followed
without reconstructing chat history. Keep this lightweight; PRs are not an extra
product-approval ceremony or a reason to fragment work unnecessarily.

Before final PR review, run Claude Code's **`/simplify`** on the implementation
slice. Inspect its changes, retain improvements to clarity/reuse, and rerun the
checks affected by those changes. Preserve behavior and avoid speculative
abstractions or broad unrelated cleanup. The final Astra reviewer sees the code
**after** simplification; simplification never substitutes for independent review.
If the installed command is unavailable, record that fact rather than claiming
it ran, and use an explicitly reported equivalent cleanup pass.

Every PR receives an **independent Astra Medium review**. The implementer does
not review its own work for this gate. A favorable review is authorization to
merge without asking Brian again, once required checks pass and substantive
findings are addressed. Review the final changes; material changes after review
need another review of the affected work. Record reviewer outcome and validation
in the PR. Fable's visual verification remains required for frontend work.

**Perfect is the enemy of good.** Block on correctness, broken behavior, meaningful
maintainability/security issues and required failing checks. Do not churn working,
understandable code for speculative abstractions, subjective preferences or
cosmetic nits. Record useful nonblocking follow-ups and ship coherent slices.
This authorization does not extend to another repository, a release, deployment
or modification of the installed daily driver.

## Implementation choices — revisable

These are selected defaults to prove, not new product constraints or completed
architecture claims. Add the concrete result/ADR when each proof completes.

| ID | Choice | Reason and verification |
| --- | --- | --- |
| D-11 | Files, editor/LSP and browser capabilities start as optional context libraries and composed views using existing actions/manage. | Prove a real gap before proposing another SDK verb. Enforce configured roots, machine identity, symlinks and revision-checked saves at the resource owner. |
| D-12 | Browser profiles are explicitly isolated from existing Chrome, persist until explicitly cleared, and prioritize human input over agent input. Agent activity remains visible. | Supports signed-in sites and pairing without surprise credential reuse or competing input. Prove remote interactive browser versus native embedding across devices before finalizing transport. |
| D-13 | Browser pins capture the selected element or viewport immutably with origin/document identity. Reopening a live page is distinct from the retained capture. | Evidence survives navigation/session end through explicit board retention; a selector alone is insufficient. |
| D-14 | Human requests use a context-owned durable record, conditional response settlement and generic action-result recovery. | Separate logical request identity from invocation identity; prove long waits, restart, competing replies and acknowledgement. Do not serialize promises or claim a dead Pi tool call resumed. |
| D-15 | Context-authoring proofs use isolated Shells plus the two workflow scenarios, the real compiler and controlled action fixtures. | Covers everyday layout and dynamic context creation without dependence on installed personal configuration. Helpers/templates stay optional copy-owned code. |
| D-16 | One shared leaf implementation follows final LoaderMotion, with editable source/Lottie; visual settling never delays readiness or keeps completed controls disabled. | Preserve the independent gust/drift cycles and accessible announcements; one owner changes shared assets before consumer migration. |
| D-17 | Final failure styling uses header state slots. Show daemon loss once at the shell level and local failures in their owning headers. | Avoid duplicated alarms while preserving accurate runtime versus renderer/compile state and usable last-good/fallback sessions. Verify with Fable. |
| D-18 | Preserve authored agent prose versus machine-fact voices when reconciling Row and SubagentCard. | Fable's visual consistency must retain the existing authorship contract; user-owned components can customize the convention. |

## Readiness and progress

2026-09-06 — Handoff clarification: Brian authorizes all Tend QA captures,
including checking his local setup and sharing QA screenshots/recordings with
Anthropic/Claude for Fable's visual reviews. This supersedes the earlier
isolated-fixture-only capture limitation. It does not authorize installs or
configuration changes to the daily driver.

Use the **Personal** profile for local work; Brian explicitly instructed agents
not to connect to the devbox during this preparation. Do not require gcloud
login or an SSH check as a prerequisite for the handoff. Remote acceptance
evidence remains a separate delivery item, not something proved by this choice.

2026-09-05 — Reviewed remaining file/browser/editor, request/reply and context
creation boundaries. No additional product question currently blocks their
bounded proofs. Technical feasibility is still work to perform; it is not a
reason to ask Brian to choose libraries or transports. A new primitive requires
an evidenced narrow proposal if one is discovered later.

2026-09-05 — First implementation assignment: EFF-01 complete remote-supervisor
comparison, delegated to Astra Medium with exclusive source/test ownership.
Fable frontend work is being prepared separately. No implementation ticket is
closed by this assignment.

2026-09-05 — Readiness handoff clarification: Brian is still present and will give
his good-night signal before the broad overnight run. Only the bounded EFF-01
comparison was started during readiness. Do not launch further implementation
passes before that signal. An optional 30-minute recurring follow-up was rejected
by automatic approval review and was not created; no recurring automation is
needed for readiness. Claude's explicitly authorized quota-reset wakeup rule is
separate and still applies when a limit actually occurs.

Fable CLI availability is verified (`claude-fable-5-1`, High). `/design` is
available, but `/design consent` returned HTTP 403 and suggests `/design-login`.
Do not claim direct Claude Design access is connected. Codex retains Chrome
artifact access and can supply the inspected design and visual evidence to
Fable; this is a viable collaboration route and does not block readiness.

2026-09-05 — Brian explicitly authorized the optional 30-minute wakeup. Automatic
approval review nevertheless rejected the proposed implementation-resuming
automation because it also authorized broad multi-ticket work and potential
merges. No automation was created. Ordinary active-task work and the separate
Claude quota-reset wakeup authorization remain unchanged.

2026-09-05 — Brian requested a commit, tag and push checkpoint before the broad
implementation run. Checkpoint branch: `codex/backlog-checkpoint-2026-09-05`;
annotated tag: `backup/backlog-ready-2026-09-05`. Includes the backlog cleanup,
delivery decisions, documentation links, frontend harness launch configuration,
and the started remote-supervisor Effect candidate/tests. This candidate is
checkpointed work, not an independently reviewed or merged implementation.
Verification at checkpoint: all 55 tickets indexed/assigned (53 retained), local
backlog links valid, 15 supervisor tests/146 assertions passing, core typecheck
passing, dependency boundaries passing across 304 modules, whitespace clean.
Full integrated/native/visual delivery verification remains outstanding.

2026-09-05 — Proposed [scoped goal and success contract](success.md) now defines
a closure proof for every ticket, finite helper/performance scopes and the
implementation-versus-physical-acceptance boundary. It is awaiting Brian's
agreement; no goal was started and no physical-check waiver is assumed.

2026-09-05 — Brian clarified that the success sweep should keep overnight work
controlled and guide subagent/Fable goals. The proposed success contract now
requires phone/iPad emulators, bounded assignment contracts, at most two active
implementation assignments, dependency-ordered integration and explicit stopping/
handoff evidence. The complete backlog remains the target without a guaranteed
one-night completion claim. These controls govern how the scoped goal executes.

2026-09-05 — Brian approved the complete success contract and supplied the
good-night start signal. The persistent delivery goal is active. All 53 retained
tickets remain in scope with the bounded assignment and evidence gates above.
Runtime comparison resumes first; Fable owns the shared kit/loader slice.

2026-09-05 — Brian explicitly forbids using the frontend-design skill. All
frontend assignments follow Tend's design contract and approved Fable proposals;
do not load or apply that skill or its generic aesthetic guidance.

## 2026-09-23 — Brian: Board priority and shape rulings

- **Priority:** direct manipulation first, agent drawings second, Apple Pencil and ink feel third.
- **Board helpers:** `boardPlace`, `boardFlowchart` and `readDestination` move into `tend/kit`, not the SDK (B10; ST-08, SDK-09 and WB-07).
- **File cards:** show current lines at their range, mark changed lines and allow one-click comparison with the original (B15, WB-04).
- **BD-22:** a frame, not a group.
- **BD-29:** a new `elbow` route.
- **BD-35:** boxes take S/M/L text sizes.
- **BD-48:** no per-point pressure for now.


## 2026-09-23 — Brian: the board supports all of Mermaid (hybrid)

- **Every Mermaid diagram type renders on the board.** That covers erDiagram,
  sequence, class, state, gantt, mindmap, pie, gitGraph, timeline and every
  other type Mermaid draws, not only flowcharts. They render through
  Mermaid's own renderer as one diagram shape that keeps its source. Opening
  the shape edits the source, and the drawing re-renders from it.
- **Flowcharts keep converting to native shapes**, as WB-03, WB-06 and the
  BD-24–38 chain have them.
- **Native conversion grows one type at a time.** The types that are really
  boxes and lines (erDiagram, class, state, mindmap) get their own tickets.
  Each one converts its type to native shapes the way flowcharts do.
- **Priority:** after the board waves running now (direct manipulation D3,
  agent drawings P2 and P3), ahead of the rest of the board queue.
- Using Mermaid's own renderer means adding the `mermaid` package. Brian
  approved that by choosing this option. It loads only when a diagram shape
  is on screen.

## 2026-09-23 — Brian: Mermaid follow-up rulings

He answered the three questions from BD-53 and BD-55:

- **The agent's image shows a placeholder only.** In the agent's image of the board, a diagram shape is
  a labelled box that names the diagram type and its title. The agent reads the Mermaid source as text
  through `board.read`. There is no new write: no `board.render` verb, no rendition field, and no screen
  sending a drawing back to the daemon. This is option (c), not the recommended (a).
  [BD-53](board/issues/53-mermaid-diagram-shapes.md) part B is rewritten to match.
- **ZenUML is left out.** A ZenUML source shows an error on the shape saying it is not supported. This
  is a BD-53 criterion.
- **Arrow ends: yes.** Arrows and lines gain an optional head at each end (none, arrow, triangle,
  diamond, filled diamond) and an optional dash. An absent value keeps today's drawing, and the person
  can use both when drawing by hand. This is filed as [BD-58](board/issues/58-arrow-ends-and-dash.md),
  which comes before BD-55 in the Mermaid order. [BD-55](board/issues/55-mermaid-class-native.md) is
  ready-for-agent behind it, with inheritance, composition, aggregation, realization and dependency
  converting to native shapes. [BD-54](board/issues/54-mermaid-er-native.md) uses BD-58 for ER's
  dashed relationships.

## 2026-09-23 — Brian: the ink work goes ahead on emulated numbers

- The ink tickets (BD-43–51 and BD-11) no longer wait for BD-52, Brian's
  iPad run of the Pencil probe (#321). They are built on the emulated values
  from BD-42's run and on each ticket's defaults.
- Every device-dependent threshold lives in one set of named constants, so a
  later device run retunes them without rework. Examples: the pointer rate, the
  palm and fingertip contact sizes, the hover handling, the touch slop.
- BD-52 stays open, ready-for-human, as the retune step.

## 2026-09-24 — Brian: Pencil probe merge and device checkpoint

- The reviewed Pencil probe code may merge after local CI. BD-52 stays open for Brian's real iPad Safari and Pencil measurements; emulated touch/pen proof does not close that human device run.


## 2026-09-25 — Brian: board baseline and Mermaid size rulings

- **BD-24 generator baseline:** use the immediate pre-#313 output for causal
  comparison. Its generator reproduces all 14 fixtures. Keep the 2026-09-23
  frozen audit as historical evidence and retain the separate account of the
  nine geometry differences that already existed before #313. The three-way
  comparison applies the same scorer to all three sets.
- **BD-53 embedded phone assets:** accept the final combined board replay's
  compiled Linux daemon growth of 87,537,120 → 88,983,008 bytes (+1.652%) as
  a documented exception to the original 1% criterion. Retain the embedded
  phone assets for same-origin use when the Mac is off. The separate 8 MiB
  daemon source-bundle bound still applies. The earlier branch measured
  1.658%; that remains historical evidence, not the final combined baseline.

## 2026-09-26 — Brian: Mermaid source becomes native Board elements

The agent may write Mermaid as a convenient notation, but the Board must turn
that source into native elements that the person can select and edit separately.
One opaque diagram shape is not the outcome for new insertions through any
write path, including raw `board.patch`, clipboard duplication and the
`boardMermaid` action. This supersedes the 2026-09-23 hybrid **insertion** rule,
including silent fallback from a refused native parser. It does not erase
existing Mermaid shapes from saved boards: they remain readable and editable as
source until an explicit complete conversion can replace them.
[BD-60](board/issues/60-mermaid-native-only.md)
changes the action's contract; [BD-61](board/issues/61-convert-existing-mermaid-shapes.md)
handles existing blocks; BD-54–57 and [BD-62](board/issues/62-mermaid-sequence-native.md)
grow accepted native syntax. A diagram type without a truthful native converter
must return a specific refusal and leave the board unchanged until its converter
ships.

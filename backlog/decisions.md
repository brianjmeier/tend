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

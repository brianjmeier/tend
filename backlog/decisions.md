# Delivery decisions

Brian authorized implementation of the retained backlog on 2026-09-05, with
coherent, reversible choices recorded here instead of stopping for routine
questions. This log complements the [product decisions](sweep.md),
[implementation passes](implementation-passes.md), and
[current architecture](../docs/architecture.md). It does not claim unbuilt work is done.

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
| D-06 | ~~Inbox is agent → human attention → response;~~ Mail is agent ↔ agent. Context code chooses meaning, expiry and response behavior. | Read state is separate from resolution; no automatic policy inferred from text or draw. **2026-09-23:** there is no Inbox. An agent’s request for the person is answered where it appears (HR-01, HR-02, ST-04); revisit in [IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md). |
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


## 2026-09-24 — Brian: SDK-08 follow-up rulings (#335)

- **Verb names:** the verbs stay `tend.requests.open`, `settle`, `forget` and
  `list`. They are not `tend.contexts.request`, because `contexts` is the
  deprecated alias and a workflow's owned stations cannot call `stations.*`.
- **GitHub budget:** the shared GitHub budget in `lib/github-service.ts` and
  `lib/github-budget.ts` keeps its process global for now. That SDK-08
  criterion stays open, so a `gh` call gains no latency. Revisit it if the
  global causes trouble.
- **Refuse by hand:** the person can refuse a pending request in the app.
  Each pending row gets a Refuse action that asks for a one-line reason, so
  the request is refused as the person.
- **Default taken:** #335 conflicts with current main. Main's new Day station
  still imports `lib/requests.ts`. #335 is replayed as a linear copy onto
  current main, with Day moved to the verb and the Refuse action added. #335
  is then closed as superseded.

## 2026-09-24 — Brian: LD-10's D038 precondition uses one origin and one key per route

- **The ruling:** phone credentials are isolated by origin.
  - Each route (the home, machine A, machine B) gets its own browser origin
    and its own device key.
  - Key sync carries each route's key to that route's gateway document.
  - Revoking a phone removes every key it holds.
- **Rejected:** audience binding alone, where one key signs route-named
  proofs. Brian chose the stronger isolation: a page can never touch another
  route's key.
- **Recording and order:** the choice is recorded as an amendment to D038 in
  `docs/decisions.md` by LD-10a. LD-10a is the precondition: per-route
  origins in the native launcher, per-route keys, and the refusal test. It
  lands before LD-10b: enrollment at normal setup, sync and revoke, the
  machine link, and phone failover.

## 2026-09-24 — Brian re-answered two questions (these supersede the entries above)

Brian re-answered after selecting the earlier options by accident.

- **LD-10 / D038: bind the audience.** This supersedes "one origin and one
  key per route".
  - The phone keeps one device key.
  - The signed proof names the route (the home, or the machine's route id) and
    that route's seal fingerprint. It is versioned, so an old client gets a
    clear refusal.
  - Each gateway checks that the route and the fingerprint are its own, and
    refuses a proof made for another route.
  - No per-route origins.
  - LD-10a records this as the D038 amendment.
- **GitHub budget global: replace it in a follow-up PR.** This supersedes
  "keeps its process global for now".
  - The follow-up is stacked on the SDK-08 copy.
  - The PRs station answers the other stations' `github` requests, and the
    `globalThis` gates in `lib/github-service.ts` and `lib/github-budget.ts`
    go.
  - A `gh` call routed that way waits up to one PRs loop; that is accepted.
  - SDK-08's "no globalThis in lib" criterion closes with that PR.

## 2026-09-24 — Brian: new tasks use Opus at medium effort

- Every new task runs on Opus at medium effort: builds, reviews, simplify
  passes, landing and backlog work alike.
- This replaces the earlier per-ticket model and effort choices, including
  Fable for frontend under D-04.
- Workflows already running keep the settings they started with.

## 2026-09-24 — Brian: continuation rulings on landing and open work

- **Reviewed work may be committed, pushed and merged.** GitHub Actions has no
  credits for this project and Brian will not add them. Run CI locally; after
  review and local verification, use the administrator bypass to merge in
  dependency order. Never treat a job that failed before a runner started as
  a code failure.
- **Dependencies:** installing versions already in `bun.lock` for local CI is
  allowed. Adding a new package still needs Brian's approval. The installed
  Tend configuration under `~/.config/tend/` remains out of bounds.
- **LD-10 / D038:** after audience binding left the shared-origin key risk,
  Brian chose to isolate machine-served code from the origin holding the phone
  key (option 1 in D038's amendment). The native door supplies trusted app
  assets; machine data reaches it through canonical `/v1/` routes, and
  authored views run in an opaque sandboxed frame. This does not itself turn
  on automatic machine doors; normal enrollment, grant sync/revoke, failover
  and release proof remain LD-10b work.
- **SDK-08 GitHub follow-up:** PRs answers only the two reviewed Workers reads,
  `gh pr view` and `gh pr checks`. Arbitrary managed `gh` commands are not
  proxied through PRs; generic writes need a separate authored protocol with
  an explicit uncertain-outcome rule.
- **CS-22:** replace the remaining 250–500 ms real-time liveness races with
  deterministic progress checks. Preserve the behavioral claim — work held
  behind a gate does not block the next operation, and it proceeds when the
  event is released — without preserving an incidental numeric wall-clock
  bound. This supersedes the ticket's earlier "no assertion weakened" wording
  for those short deadlines; the other assertions remain.
- **AG-03:** when two New-session intakes submit while the first is still
  awaiting authored validation or spawn, queue the second behind it. Each
  retains the program picked at its own press; neither may inherit the
  other's program.
- **BD-42 / BD-52:** the reviewed Pencil probe code may merge after local CI.
  BD-52 remains open for Brian's real iPad Safari and Pencil measurements;
  emulated touch/pen proof does not close that human device run.
- **LD-10b Linux linger:** ordinary managed setup treats a persistent
  `systemd --user` manager with linger enabled as a one-time host prerequisite.
  If it is absent, Tend gives an explicit prerequisite refusal. Normal setup
  does not request sudo or run `loginctl enable-linger` itself.
- **LD-10b offline revoke:** the home records a phone revocation and advances
  its grant revision immediately. The action reports each enrolled machine as
  pending until that machine durably applies the removal and acknowledges the
  exact revision; an offline machine is never reported as fully revoked.
  Reconnect catch-up clears the pending state only after acknowledgment.
- **LD-10b off-gateway enrollment:** when Mac phone access is disabled,
  ordinary setup prepares and proves the persistent machine service locally.
  Relay enrollment waits until phone access is enabled; setup does not open a
  registration-only relay connection while the gateway is off.
- **Provider state migration:** Brian's installed daily driver has run only
  main or released builds, never the prerelease #307/#231/#282 provider
  branches. Schema v4 therefore means the SDK-08 request document written by
  main; the provider replacement migrates that v4 through its later rungs.
  Actual-main-v4 fixture restoration remains the proof.
- **LD-10b pairing and shared relay:** every phone pairing starts from a QR
  minted by the trusted Tend installation on a Mac or Linux PC. Only that
  installation root may mint a pairing invitation; a relay webpage and an
  enrolled machine cannot mint one or create the phone key. Scanning opens the
  pinned native home door before the phone key is created. Typed relay-page
  pairing is not a Mac-off fallback. A shared relay may host multiple users,
  so cross-installation and peer-machine authorization/refusal must be proven
  before any automatic machine door is enabled. The gate remains closed.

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

## 2026-09-30 — Brian: BD-22 stored groups

The board stores groups (option 1 of [BD-22](board/issues/22-groups.md)),
reconfirmed 2026-10-01 ("build groups right away"). This reverses the
2026-09-23 "BD-22: a frame, not a group" ruling. Each shape may carry one flat
`group` id: no nesting, no name, and no meaning to Tend. Clicking a member
selects the group, members move, duplicate and delete together, a double-click
selects only the member, and ⌘G / ⌘⇧G group and ungroup in one patch and one
undo. Agents group with the same `set` ops.

## Historical readiness notes carried from 242d0cac4

2026-09-23 — Brian's rulings for autonomous delivery:
- **CI.** GitHub Actions stays off until the repository is public. The gate is
  a local run of every CI job with bun 1.4.2: the five test shards, the gate,
  the fault harness, streaming performance, check-types and check-deps. Each
  failure is either fixed or shown to reproduce identically on main.
- **Merging.** At most 10 open PRs at a time. Claude merges a PR when it is
  green: local CI as above, an adversarial review, a /simplify pass, and
  visual proof in the PR body.
- **Visual proof** for every PR and every closed ticket: screenshots or video
  of the running app for anything a person sees, and terminal captures for
  backend and test work. It is committed under `backlog/<feature>/evidence/`.
- **Defaults.** For a question Brian has not answered, a sensible default is
  taken only when it is easy to change and isolated, so that reversing it
  costs minimal rework; otherwise the work waits for him. Every default is
  written on its ticket.
- **Models.** Sonnet and Haiku take no real work. Opus implements; Fable
  implements and reviews frontend.
- **ST-02 closed.** The rename to Station is done.
- **#282 rulings accepted:**
  - Providers own their permission policy: Tend never auto-declines and never
    forces a policy. This supersedes Lane 0's "never bypass".
  - Tend's guidance reaches a program only through launch flags. Tend never
    edits a user's provider setup.
  - Switching provider always works, for any conversation.
  - A missing program is not a Tend error.
  - AG-01 is no longer excluded.
- **The board is a priority.** In this order of pain: direct manipulation,
  agent drawings, and Apple Pencil and ink feel. A board project is filed for
  it.
- **ST-03 decided** (later the same day): the first launch is stock, with
  the built-in stations Workers, Pull requests and Tunnels. Customization
  ships alongside it behind one beta setting flag. Only the flag's label,
  the docs and the README say it is beta and that the SDK may break, like pi
  packages; nothing else in the UI is marked. One name. ST-05, ST-06, ST-07 and CB-01 are beta features of
  launch 1, not parked. See the launch-decoupling spec.

2026-09-23 — Brian on #289 (HTML shapes and board comments). He wants the
feature and trusts its logic; the UI was not there yet.
- **After a batch is sent,** each comment stays as a pin anchored to its
  shape or element. It shows it was sent, the agent's reply threads under it,
  and the user or the agent resolves it. Resolved pins hide behind a filter.
- **Drafts** are synced through the daemon with the board, so they carry
  across devices. The agent never sees a draft until it is sent.
- **Comment mode** is a tool in the toolbar with its own key. Pins are always
  visible.
- **HTML shapes** scroll only when not commenting (Brian revised this the
  same day, dropping the fully live preview). The content scrolls inside its
  box and hover styles show; links, forms and clicks do nothing. There are no
  scripts, no network access and no navigation. Dragging anywhere on the shape
  moves it.

2026-09-23 — Brian, more rulings:
- **CFG-05:** each host holds its own credentials. Settings shows which hosts
  lack one. Nothing secret travels between machines.
- **SDK-08:** build the SDK verb (a daemon-held, restart-safe request that
  carries its sender's identity and is visible to Tend). The receiver reads
  pending requests through its ordinary loop, with no new section. The
  userland `lib/requests.ts` becomes an adapter and then goes.
- **ST-16:** Tend does not call a model directly for now; the ticket is
  parked until a feature cannot live without it.
- **Live checks:** a local Docker devbox (systemd and sshd in a container,
  torn down afterwards) is allowed for remote-machine checks. This session's
  Claude credentials may be passed to a local test daemon in this container
  for live agent checks; they never leave the container.
- **LD-07:** Brian notes the relay already lets a phone connect without the
  Mac, and the Mac is only needed to start (pair) it. To be verified against
  the blocked LD-07b branch before re-asking.

2026-09-23 — Brian, before leaving:
- **Board helpers** (boardPlace, boardFlowchart, readDestination) move into
  `tend/kit`, not the SDK (B10). This covers ST-08, SDK-09 and WB-07.
- **File cards on the board** show the file's current lines at their range,
  with a "changed" flag when those lines differ from when the card was
  pinned; one click shows the original (B15, WB-04).
- **Starting a session** offers the same provider picker the conversation
  has, defaulting to the station's configured agent. This is filed as AG-03 (renumbered from AG-02, which #307 uses for "Workers on any program")
  and follows #282.
- **A failed station action** shows where it happened (on the row or card
  that ran it) (B12, HR-03). *(Amended the same day: the Inbox half of this
  ruling (never in the Inbox, 7-day history, default filter "Needs you") is
  void; see the entry "there is no Inbox on main" below.)*
- **Phone and remote machines:** the Mac is needed only to pair. After that,
  the phone reaches a remote machine through the sealed relay pipe with the
  Mac off. If today's code cannot, that is a bug to fix before LD-07b drops
  the old path (B17).
- **The leaf loader stays paused** (UX-10, UX-11). An agent only lists what
  its three branches contain.
- **Nothing is off limits while he is away.** The execution plan runs under
  the agreed rules.

2026-09-23 — Brian: phone→remote with the Mac off is automatic (when Tend
sets up any remote machine, with the Mac on and once, it registers that
machine with the relay, gives it the phones the Mac has paired and keeps that
list in step, including revocations; when the Mac is unreachable, the phone
switches to that machine by itself and shows its stations); LD-07 closed
(landed in #201).
- **The answer was "Automatic".** It replaces B17's default ("unsupported at
  launch"). The work is filed as
  [LD-10](launch-decoupling/issues/10-phone-reaches-machines-mac-off.md) and
  is launch work.
- **D038's precondition comes first.** Phone credentials must be isolated by
  origin or audience before automatic setup installs a machine phone door.
  The native launcher does not do this yet: it isolates one installation from
  another, but the home and its machines share one origin, and the device
  proof names no audience.
- **LD-07 is closed.** LD-07b landed as `df15b5ae` in #201 (2026-09-14),
  together with `34a2507e` "Restore sealed machine access". The branch
  `codex/installation-ld07-daemon-cleanup` is stale. Delete it; do not
  merge it.

2026-09-23 — Brian: there is no Inbox on main; the concept is removed from the
backlog; see [IR-01 — Revisit: a place for what needs you (an Inbox)](inbox-revisit/issues/01-a-place-for-what-needs-you.md).
- The native Inbox left the shell on 2026-09-13 (`0830cbb9`, PR #173). Its
  daemon feed, wire types, SDK `inbox(draw)` projector and example
  projections are still on main as residue, and a separate code PR removes
  them.
- D-06 keeps only its Mail half. An agent's request for the person is shown
  and answered where it appears: the asking row or card, and the quick reply
  (HR-01, HR-02, ST-04).
- A failed station action shows where it happened (HR-03). The Inbox half of
  the earlier ruling is void.
- Rewritten without the Inbox (IDs kept): HR-01, HR-02, HR-03, SDK-04,
  WC-04, CFG-04, ST-06, ST-10 and the human-requests, SDK-generality,
  configuration and launch-decoupling specs. No ticket existed only for the
  Inbox, so none was deleted. Historical records (research, closing proof,
  dated entries, done tickets) carry a dated note instead.
- 2026-09-23: the Inbox residue was removed from main in
  [PR #290](https://github.com/brianjmeier/tend/pull/290) (main `e35a31b0`);
  details on [IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md).

2026-09-23 — Brian, on PRs (replaces the earlier merge rulings):
- **No PR cap, and nothing is merged by agents or by Claude.** PRs are opened
  and left open for Brian. Work that depends on an unmerged PR stacks on that
  PR's branch.
- **Never** force-push, merge `main` into a PR branch, or rewrite a pushed
  branch to satisfy GitHub's rebase-merge. None of that is needed when nothing
  merges.
- The gates stay: an adversarial review, /simplify, local CI and visual proof
  in every PR body.

2026-09-23 — Brian, board and PR shape:
- **Every PR is linear, with no merge commits**, because rebase-merge is the
  only way anything will ever merge. A PR that has a merge from main gets a
  linear copy: its commits are replayed onto main on a new branch, checked
  tree-identical to the tested head, and the old PR is closed as superseded.
  This applies to #282, #289 and #230 once each workflow pushes its final
  state, and to the four close-now gap PRs.
- BD-22: a frame, not a group.
- BD-29: a new `elbow` route.
- BD-35: boxes take S/M/L text sizes.
- BD-48: no per-point pressure for now.

2026-09-23 — Brian, on #307 (the linear copy of #282):
- **A18 is kept as #307 has it.** When OpenCode cannot load a session on
  revive, Tend refuses in OpenCode's words and keeps the recorded session. A
  fresh session starts only on an explicit request, when the session is truly
  gone.
- **A move takes a switched conversation as it is.** The conversation keeps
  its program; a station's agent is only the default for new sessions.
- **Providers are identified by their icon, like T3 Code, never by their
  name.** Wherever a program appears, Tend shows the provider's icon, then the
  model, then the effort level. There is no program-name text and no
  endpoint or region text. The full name is in the tooltip and the accessible
  label. The data comes from the conversation's snapshot from first paint.
  This is built inside #307, which also gets a complete visual tour of every
  UI surface it adds.
- The spawn-time picker is AG-03. It was renumbered from AG-02, which #307
  uses for "Workers on any program".

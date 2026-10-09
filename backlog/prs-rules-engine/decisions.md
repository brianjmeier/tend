# Rules Engine decisions

This is the reviewable decision record for the Rules Engine consolidation. It records choices and their reasons, not internal deliberation. Implementation, verification and review references are added as each slice completes.

## Brian's accepted choices

| Decision | Choice | Source |
| --- | --- | --- |
| Implementation base | C's plain-TypeScript obligation implementation, with B's GitHub-native IDs | Decision artifact screenshot, 2026-10-02 |
| Held fix with newly owed work | Wake the fixer | Screenshot |
| Self-review | Keep the feature and its Review action in PRs; its completion does not discharge fix work | Screenshot and follow-up discussion |
| Red CI identity | The head commit, not each rerun | Screenshot |
| Fix press with nothing owed | Refuse with a reason | Screenshot |
| Existing memory | Preserve old handling until the head changes | Screenshot |
| Discharge retention | Never prune handled obligation IDs | Screenshot |
| Prolog | Read-only on-demand/offline explanation, outside the automatic tick | Screenshot |
| Verification | Snapshot checker plus bounded sequence walk | Screenshot |
| Library scope | Generic decisions and obligation accounting; station-specific policy remains in stations; execution remains outside the pure engine | Architecture discussion |
| Delivery scope | PRs and Backlog first, Day and Workers next as part of the initial delivery, then other applicable station policies | Station-wave discussion |
| Local proof | A separate runnable setup; test by executing the real daemon, station controllers and renderer, not by source inspection alone | 2026-10-03 instruction |
| Integration gate | Wait for tend PR 514, then rebase preserving existing work | 2026-10-03 instruction; satisfied on main 0c74dfc89 |
| Review/ship | Astra reviews the file-based plan; independent closing review; open a PR; later authorization allows merging this PR after all goals/checks pass, never changing the daily driver | 2026-10-03 instructions |
| Last pass | Apply cursor/plugins pstack no-comments after opening the PR, commit and reverify | 2026-10-03 instruction |

## Implementation decisions

Added during implementation with the affected paths, reason, and verification outcome. No implementation decisions are treated as Brian's approval of future merges or installation.

### D01 — Preserve and rebase the research branch

Keep the local checker, findings and comparison commits, and rebase them onto main `0c74dfc89` rather than resetting away useful research. Leave the user's exported transcript untracked and untouched. The rebase completed without conflicts.

Baseline on 2026-10-03: `env -u CLAUDECODE bun run test:examples` passed 3,374 tests (5 skips, 0 failures); `bun run check-types:examples` and `bun run check-deps` passed, including runtime ownership.

### D02 — Use a file-based plan and Astra review

Brian will be away, so do not require a plan-mode approval interaction. Save the executable plan in `backlog/prs-rules-engine/plan.md`, run Astra in read-only mode against it and the real source, verify the findings, and revise before implementation. Keep review output beside the plan for later inspection.

### D03 — A local pure library, not a second scheduler

Use `examples/stations/brian/lib/rules-engine/` as the named authoring module. Move/reuse the existing predicate evaluator and checker rather than wrap them with another matcher. Keep `makeLaneStore`, session orchestration, retries and persistence in the existing work runtime. This keeps evaluation useful to Day and Workers without making them understand coding branches or checkout/session memory, and respects Tend's opaque-workflow contract.

### D04 — Salvage C deliberately rather than cherry-pick it

C predates main's released/releaseAfter handling and its library is coupled to worker memory. Preserve current runtime behavior and carry over its demonstrated assignment/receipt scenarios and sequence walk into the new seam. Its old Backlog empty briefs are not meaningful adoption; Backlog gets its own durable policy.

### D05 — Retain history without broadening its applicability

Never pruning means retain prior scopes and identities, not crediting a fix at one PR head against unrelated work at another. Use opaque policy scopes: PR policy chooses head-sensitive coverage, Backlog chooses durable completion with an explicit re-spec generation. Accumulate receipts and reopen by advancing generations, never by deleting past receipts. This also avoids C's last-record replacement on head movement.

### D06 — Preserve Backlog's existing durable promises

Ticket text/comment changes do not automatically re-spec or re-start a handled ticket. Only existing explicit Spec/unclear routes reopen spec work. Preserve manual Start overrides, Workers-owned delegation and source catch-up fences. These different lifetimes are the concrete second consumer that prevents a PR-shaped generic engine.

### D07 — Omit policies that are not engine jobs

Shells has only explicit spawn. Tunnels' network/mail retry cadence belongs to its connection adapter. Preserve both instead of adding wrappers for one conditional. Pantry's placement/readiness decisions fit, but destruction/provisioning lifecycles stay with Pool. Workers workflows keep their existing ability to hop without a pre-drawn edge.

### D08 — Isolate terminals as well as the daemon

The default Zellij namespace is shared even with a different daemon socket. The local proof must use a private terminal/environment namespace or the existing real-child terminal adapter. State for a local daemon follows its private socket directory; do not pass the local-refused `--state-directory` option. Load actual Brian station factories, not similarly named lifecycle fixtures, and use the real source-local TendApp renderer.

### D09 — Prolog explains evidence; TypeScript decides hypotheses

Give the optional read-only Prolog adapter resolved engine evidence and alternatives computed by the same station policy. Do not independently re-encode PR detection/migration or lift frozen holds. Keep the runtime outside ticks/view bundles, restrict query choices, safely quote text, and bound input/results/cache. The explainer has no execution or persistence capabilities.

### D10 — Correlate reports to immutable assignments

Astra P1: a conversation can be reused before an old queued report arrives. A modern report must carry the durable assignment ID for its captured route/generation/scope/IDs; validation happens before external effects or credits. Duplicate terminal reports are idempotent, and ready-to-Push/draft-to-Post use explicit continuation identity. Missing identity is allowed only for a specifically migrated legacy execution, never inferred from a modern session. Report codecs, briefs and mailbox correlation migrate together.

### D11 — Serialize durable transitions and preserve intervening history

Astra P1: atomic rename prevents torn JSON but does not order concurrent writers. The existing lane store gets one commit path that computes against current state, persists before publication/acknowledgment and refuses work if its assignment could not be committed. Failed-start rollback restores only its transient changes; it never restores an old whole-memory snapshot over newer receipts. Controlled reversed-write/restart and concurrent action/report scenarios will verify this.

### D12 — Preserve asks that arrive during a review

Astra P2: GitHub's later submitted-review timestamp currently hides a request that arrived mid-review. Expose relevant native ask identities independently of that moving cutoff; apply captured receipts plus explicit legacy/external-review coverage in PR policy. Preserve existing author/mention/intent validation and the held-draft behavior. Add mid-review and held-reply arrival cases rather than merely switching the old head predicate.

### D13 — Account for all execution routes

Astra P2 and scout verification: scheduled work, self-review delivery starting a fixer, moved-head Post, explicit Spec relay, Backlog Keep/specced and accepted delegation all use the same bridge. Ordinary mail/answers continue the frozen assignment rather than starting a generation. The plan contains the transition table and the tests must exercise these real entry points.

### D14 — Bound Prolog outside the daemon thread

SWI queries are synchronous; a Promise timeout cannot cancel one. Run the optional offline explainer in its separately owned diagnostics process/worker, with fixed typed queries and bounded data. Missing/failing Prolog must not affect the station tick. The runnable setup uses the real-child terminal and explicitly does not claim native PTY takeover.

### D15 — Keep each station's existing executor

The shared lane scheduler is the sole executor for PRs/Backlog lane consumers, not a universal scheduler for every station. Day's report-book claims, Workers' monitor owner and Pantry's Pool retain their lifetimes and writes; they consume the pure decision module without receiving new parallel ledgers or loops.

Whole-branch baseline: `bun run check-types` and `env -u CLAUDECODE bun run test` passed on the rebased research branch (11,610 pass, 141 skip, 18 todo, 0 fail across 769 files). These are baseline results, not proof of the new engine.

### D16 — One evaluator with a neutral public snapshot interface

The canonical evaluator/checker now live under `lib/rules-engine`; `lib/lanes/rules` and `check` are compatibility re-exports, not separate implementations. `evaluateSnapshot(checks, facts, input)` needs no ledger and returns only a decision and ordered JSON check evidence, not the subject or callbacks. Legacy string input remains compatible; new nonactor policies pass `undefined` explicitly. Engine declarations and IO/execution remain separate.

### D17 — Abandon unsuccessful assignments without credit or deletion

An assigned-but-failed batch must not leave its IDs permanently reserved and its route idle. Add an explicit retained abandoned assignment state/transition. Late completion of an abandoned batch cannot create credits; its debt becomes outstanding for retry. This was identified while reviewing the pure foundation, before claiming runtime completion.

### D18 — Typed decision tables for genuine choices

Eligibility checks alone should not force station code to reinterpret failure names as every possible action. Add `selectSnapshot` over named branches using the same evaluator, returning the first eligible branch and all ordered neutral evidence. No implicit last-row fallback; a station must declare its fallback branch. Pantry allocation/configuration and Retrospective start/reuse are concrete consumers.

### D19 — Pantry owns its resources; policy owns placement and readiness

Pantry's pure declarations choose reuse/prepare/recycle/wait, database readiness, clone configuration follow-through and the inclusive wait limit. Pool still owns serialized state, jobs, stop/prepare/provision, expiry and release. `explainLease` reuses these declarations and can simulate available capacity without settling a request or changing the pool. It returns no connection credentials. The existing 15 Pool scenarios were locked down first; new read-only/what-if tests went red on the missing explanation interface, then passed with adoption.

### D20 — Retrospective request reuse, not automatic retrospectives

A friction request selects reuse or start from the existing persisted Run book. Existing manual Run/Discuss, grants, stop/withdraw and report behavior stay intact. `explainRequest` can evaluate a hypothetical new request without spawning/writing. Extract the existing request authorization/decoder into a shared read path used by both execution and explanation, rather than duplicating validation or putting it in the engine. The new diagnostic test went red before implementation; existing behavior and shared validation remain green.

### D21 — Day and Workers retain their current state owners

Day's Night checks and report admission now use the pure evaluator but retain Night starts, ReportBook claims/drafts, scheduling and effects. `explainTonight` evaluates the current selection or the existing known-blocker override as a read-only hypothetical. Workers uses named policies for tidy eligibility, monitor admission/news/failure pause and accepted workflow landing, with existing held proposals, MonitorRecord and stay history as authority. No duplicate ledger/scheduler, graph-edge requirement, consent inference or new mail durability is introduced. Agent verification: 1,734 Day tests and 68 focused Workers tests passed; final integration and actual daemon/UI proof are still required.

### D22 — Preserve declared-directory scope in source transfer

The integration suite rejected ordinary sibling imports inside an explicitly linked shared directory. Collection lost directory-link provenance and bounded each nested file as an independent file anchor. Fix the generic source owner to retain the declared logical/physical directory root, while keeping independent file links, nested scopes, retarget checks, bare-package/UI boundaries, resolver equivalence and transfer budgets strict. No workflow-specific core branch or flattened/copied engine workaround. Red reproduction was confirmed before the fix; the lead reran all 11 actual reference-station transfer/reach tests green. Final independent security re-review reports the vulnerability closed with no remaining confirmed collector findings; the lead's final collector suite passed 83 tests and dependency/runtime checks passed.

### D23 — Keep the local proof source-matched and host-private

Materialize current production station/view/lib bytes and change only disposable composition entries to bind fictional external services, owned local Git, the real private acceptance-process terminal and deterministic real Pi child. Pantry's returned declaration can be composed with the private machine without a production fixture flag; Retrospective already uses the profile machine. The real daemon, SDK, writer, actions, persistence and TendApp remain unchanged. Startup must prove responsive HTTP/app behavior, not merely a listening port and six draws: actual execution exposed a Vite CPU/HTTP hang that is being fixed before UI proof.

### D24 — Verify and fix the Pantry explanation counterexample

The independent review found that a same-holder schema replacement was explained against its pre-release state and incorrectly said wait, while live placement released/recycled that holder's old slot. A new public-path test reproduced this. Share the same request-state projection and preparation between serving and explanation; the diagnostic does not persist the projected release. The new case and all 19 Pool tests pass. No resource lifecycle or authorization moved into the engine.

### D25 — Explicit unclear reopens Start after re-spec

Backlog's durable Start credit is retained across edits/comments, but an explicit builder unclear is a new generation of work after re-spec, as its existing integrated tests promise. Reopen Spec and Start atomically on that accepted transition, retain old receipts, and allow the second delegation only after the new spec lands. This is a source-compatible continuation, not an automatic restart on every ticket update.

### D26 — Update authored fixture contracts honestly

PR Row now requires work evidence. Add explicit empty evidence to the existing visual fixture factory instead of making the production field optional or casting the fixture. The lead reproduced the core type error and reran `check-types:core` green. Visual fixtures are layout data, not evidence that live station behavior ran.

### D27 — Use an available independent reviewer

The first early-review launch failed before reviewing because Fable 5.1 was unavailable on the configured route. Re-run with available Opus rather than claim a review occurred or change model configuration. The review ran real targeted probes, confirmed the Pantry counterexample, and found no other confirmed issue in its completed engine/Day/Workers/Retrospective scope; final runtime/lab review remains separate.

### D28 — Grant diagnostics narrowly at the real capability owner

Actual PR-worker authentication refused the otherwise valid read-only explanation because its task grant did not include the new action. Add only `prs.explain`, `backlog.explain` and `day.explainTonight` to their existing task-specific profiles. No cross-station grant, PR subworker diagnostic grant or broader report/retry authority. The capability regression went red before the change; 16 capability/delegation tests passed. Positive agent proof requires a new source-matched lab root.

### D29 — Keep renderer presentation separate from backend authority

The full examples callability gate reached backend `report`/`retry` through the PR view's imports. Resolve that ownership leak by separating presentation from policy/accounting code, not by granting backend procedures to every UI caller. The subsequent full examples shard passed 3,518 tests with no failures; complete closing checks and a fresh rendered view are still required.

### D30 — Fence linked-directory aliases physically as well as logically

The independent security review found a file alias inside a declared linked directory could resolve to an anchor whose relative import escaped its physical directory while appearing logically inside. The lead reproduced acceptance of a synthetic value `42`, then reran the same fixture after the source-owner correction and observed refusal. Require physical containment and logical-to-physical mapping agreement; keep file links narrow. Final security re-review explicitly closed the original vulnerability and found no remaining confirmed collector findings. The separate lab Git argument boundary is a different review scope.

### D31 — Repair execution counterexamples at their production owners

Real cross-station execution found Retrospective's publisher creates a 0755 directory where its roster requires private state, and Night records an 813-character double-claim title where its decoder accepts at most 200. The publisher now serializes private atomic 0600 writes under a verified 0700 parent and retains backups. Day clips only the display title at its owning publication seam, shares the decoder limit and keeps the full goal in the feed. Both regressions went red first; the lead's combined repair run passed 45 tests and full types. The owners also passed 1,779 Day tests and 605 adjacent Retrospective/publication tests. A fresh cross-station run and restart remain required. Existing malformed/nonprivate state is not silently rewritten.

### D32 — Closing gates are requirements, not exceptions

The complete test run passed the examples, stations and machines shards but failed the new generic `context` spelling and misleading retry-message budgets; the browser-backed gate found a light Venn label below AA contrast. Fix the vocabulary/refusal surfaces and rendered contrast rather than widen allowances, skip a gate or label it unrelated. Current full types, dependency boundaries and daemon-runtime ownership pass. Final full green evidence must follow the repairs.

### D33 — Persist uncertain settlement claims before outside effects

Admission and a durable pre-effect claim precede PR/Backlog external settlement. If the outside effect may have happened but its result was lost, retain that uncertainty and refuse blind replay rather than duplicate a post or grant fresh credit. Retry becomes legal only when the owning station verifies no effect remains and reports `SettlementNotApplied`. Manual Keep/specced/Post and ordinary reports use the same serialized bridge; no second completion book. Closing accounting review will verify the exceptional paths.

### D34 — Separate held continuation identity from current work

A retained ready fix A keeps its explicit held assignment while newer fix B runs. B reporting nothing, a question or failure does not silently orphan A's Push. B becoming ready explicitly replaces the hold. Push validates and projects only the held assignment's original captured IDs to its declared completion scope; it cannot credit B or new source debt. Reopen retires the hold without deleting old receipts. This preserves the accepted wake-fixer behavior without conflating a current batch and a held continuation.

### D35 — Correlation includes report semantics, not only identity

The closing review reproduced a Fix assignment posting a review and a held review publishing through a continuation report rather than Post. The owning station now declares accepted report kinds/phases before effects. A revised held review may update its draft, not bypass the explicit Post route. Assignment/session correlation is necessary but insufficient authorization for a domain effect. The repair is committed; final independent accounting review closed the scoped findings after 316 PR/runtime/UI and 107 Backlog/action/UI tests plus public-interface probes.

### D36 — Isolate uncertainty and provide verified recovery

The closing review reproduced one uncertain undraft on PR 9 preventing newly red CI on PR 10 from dispatching. The committed repair keeps the durable uncertain claim and refuses duplicate effects for its subject while other subjects continue. Reconciliation uses station-owned source verification through the normal action surface; it never erases ambiguity or treats an unverified retry as safe. Immutable effect intent and effect-specific/native source identities prevent an older identical comment/review from proving a new effect. An absent unproved effect deliberately remains held. Independent accounting re-review closed the scoped repair without a second completion book.

### D37 — Admit manual and direct effects through the same bridge

The review found manual PR Post published before accounting and cleared its draft in a second write, and Backlog Start moved Linear before committing its assignment. Persist a pre-effect claim for manual Post and atomically settle captured credit plus draft removal. Move Start's source update into admitted execution after durable capture. Self-review debt delivered to a retained completed fixer likewise starts a captured assignment instead of bare mail. Failed-write probes must leave outside state untouched before admission and preserve uncertainty afterward.

### D38 — Exact child ownership survives readiness failure and stop races

The lab review found a Vite readiness failure could lose its spawned handle, and concurrent restart/stop could record stopped before joining the replacement daemon. Retain ownership immediately at spawn and join on every failure/stop path. Add launcher-level process regressions, not another proof based solely on disappearing sockets. Strict Git argv admission must also reject exec-capable options, preserving the lab's outside-system isolation.

### D39 — Repair the measurement, not a passing visual

The Venn gate reproduced 2.3836:1 because its helper ignored rendered `fill-opacity: 0.1`; actual browser compositing produced 7.0591:1. Correct opacity compositing with a rendered regression and keep AA 4.5:1 and nontext 3:1 unchanged. The repair adds five real-browser measurement cases; production visuals are unchanged and the before/after light screenshot is byte-identical. Owner verification passed 112 Mermaid gates and 113 adjacent tests. The lead reran the whole executable-gate shard: 176 pass, 11 skip, 0 fail across 12 files. No Venn-specific exemption or production styling change.

### D40 — Classify only pure owned discovery interruption as cancellation

Preserve Effect's pure interruption as a distinct discovery-worker cancellation. Stopped hosting excludes only that typed cancellation from its current reconciliation result; actual worker/finalizer failures still fail shutdown. The real-child regression verifies reaping, scratch removal and no publication. The daemon owner ran two fresh start/health/SIGTERM cycles, both exit 0 with socket/lock gone and no cleanup errors. The lead's 45-test combined repair run and full types passed. Old exit-1 logs remain honest failed evidence, not rewritten results.

### D41 — Historical diagnostics retain exact SDK resource authorization

The automated warning about explaining a historical Retrospective run without a currently standing request was not confirmed. Independent review traced the actual SDK path: an agent must hold the exact action grant and exact request-ID resource grant before invocation. Retain the authorized historical diagnostic rather than duplicate SDK authorization or remove legitimate history. Existing request recipient/kind/asker validation still applies when a current request stands. The reviewer also explicitly closed the Pantry projection counterexample.

### D42 — Do not force an unsafe generated-workflow demonstration

The private acceptance terminal could not be serialized by the then-current generated-node source. Read-only investigation found shipped Zellij overrides daemon socket-directory isolation, while Tmux's daemon-only isolation does not make attachment metadata or launch wrappers private/self-contained. That limitation blocked physical proof instead of justifying a shared terminal shortcut. D53 later resolves the authoring/source mismatch through one general paired authoring owner, with reviewed option preservation and actual private generated-node execution; D55–D58 separately bound cleanup. No workflow-specific core test adapter is introduced.

### D43 — Grant maintenance belongs to the trusted lifecycle

Actual Night-on assistant execution persisted a retrospective proposal and then returned 400 because draw tried a trusted-only double grant under agent authority. Separate the projection from grant maintenance: Day's trusted loop catches up grants, and agent-callable projection does not borrow elevated authority. The public regression went red before repair; 228 focused tests passed and a fresh authenticated private-daemon proposal/restart succeeded. Independent review verified the exact SDK authority path, passed all 8 friction tests plus two focused cases, and found no issue; the lead also ran the 8 tests and committed the repair. The later fresh Day run stopped with daemon exit 0. The old failed stop remains evidence.

### D44 — Complete ordinary large-PR source windows

The reviewer reproduced a >100-comment PR indefinitely freezing the entire station, including another PR's newly red CI. Top-level pull pagination never fetched remaining nested comments/review-request events, while the decoder correctly refused incomplete identity windows. Preserve that completeness invariant and supply the missing native identities through the GitHub source owner's pagination; do not delete the guard or silently drop older debt. A real source-reader regression must prove full identities and unrelated-row progression.

### D45 — Head movement does not authorize an old held report

The reviewer reproduced an old held review A publishing at moved head B through `phase: continuation, land: true` without Post. Refuse publication from the old held assignment regardless of head. Explicit moved-head Post captures fresh assignment B, whose initial report may publish; preserve that control case and normal fresh re-review behavior. Scope movement is not a substitute for assignment phase/authority.

### D46 — Put verified recovery beside visible uncertainty

Expose the existing safe PR reconciliation action as an icon-bearing “Verify outcome” control beside its uncertain-effect notice. Healthy PRs need no extra control. Use the same authorized action and ordinary pending/refusal/success feedback; do not add another recovery mechanism or let a button erase a claim without source proof. This conventional placement is chosen under the autonomous instruction and will be tested in the actual desktop/phone view.

### D47 — Script the outside model, not Day's sweep

The echo-only acceptance Pi cannot produce the JSON Day's real report sweep consumes. Use a separate lab-only deterministic response adapter supplied through the ordinary `pi({ executable })` seam. It remains a real NDJSON child; response data is fictional and explicitly configured inside the private root. Do not recognize fragments of production prompts, bypass the sweep/parser/claim/delivery owner or add production fixture flags. This permits meaningful positive settlement proof rather than calling echo output a successful report.

### D48 — Do not signal a group after its owned work is joined

The bounded process repro hit EPERM on a redundant post-exit SIGKILL after the observed parent and child were gone. Stop no longer sends that unconditional signal: join parent and output drains, use bounded escalation only for surviving descendants, and keep non-ESRCH signal failures visible. The required-signal regression went red/green; 80 subsequent real timeout cycles had no unexpected result or surviving group. The exact kernel state at the failed syscall is not claimed. The supervisor also avoids duplicate SIGTERM unless restart installed a different daemon; the old Day exit-143 stop remains failed evidence.

### D49 — Keep launcher tests private and logging failures visible

Bind gated-test HOME, Bun cache and temp paths inside that test's owned root; remove only the 107 cache files traced to the earlier shared-parent spill. Startup/stop ownership now has real-process and real-daemon regressions. A post-readiness log append failure must still invalidate/surface the run, not vanish in a settled readiness promise or `allSettled` drain results. The final independent lab review remains blocked until that observable failure is closed.

### D50 — Complete goals and merge only after verification

Brian's latest message is: “continue until you are done with all, set goals, you are allowed to merge and test”. Record the explicit checklist in `goals.md`; this supersedes the earlier no-merge restriction for the current PR. Complete all work, final checks/reviews, PR creation and the requested post-PR no-comments commit before merging. No direct main push, forced history rewrite, daily-driver install/configuration, ai-sharing mirror or devbox change is authorized. The generated-workflow private-source constraint now needs a reviewed general seam to complete the execution goal, not an unsafe terminal shortcut.

### D51 — Rerun sleep-interrupted verification without weakening it

The full run timed out two concurrent cases after roughly 990 seconds. Actual powerd records show a 991-second clamshell-sleep interval. The lead reran the same two named tests with their unchanged deadlines: both passed in about 1.4 seconds total. Preserve the failed log and investigate the timed-out materialization cleanup error; rerun the whole suite before declaring green. Adrafinil is paused, so do not bypass its setting, widen test deadlines or count interrupted tests as passing.

### D52 — Routes are unique within the chosen persisted ledger

The clarity audit found the generic README incorrectly promised one ledger per subject, while the lane runtime owns one station-wide ledger/counter. The pure library permits either persistence boundary; IDs are unique within that ledger and routes must isolate independently reopened work. PR/Backlog already qualify routes by subject ID. Correct the documentation and example rather than changing working accounting. The host still correlates subject/session/assignment before effects.

### D53 — One authoring owner supplies runtime and generated source

Astra rejected independently replaceable machine/source siblings, regenerated defaults that lose constructor options, and unverified persisted-PID cleanup. The revised Workers/profile plan uses one required authoring owner for both runtime machine and node source, derives any old facade, preserves relevant options or refuses unsupported reconstruction, and requires receipt-authenticated supervision across daemon restart. Astra follow-up found no remaining concrete plan blockers, explicitly conditional on runtime proof. Implementation was committed as `c71fad865`; 93 owner tests, 39 independent security tests and the lead's 35-test subset passed. Fresh actual generated-node runs exercise source transfer, authored edges, restart and leave. OS-job cleanup proved unsupported afterward and is replaced under D55–D58; paired machine authoring does not itself prove process cleanup.

### D54 — Keep memory and row projection synchronized in one place

The clarity audit identified 15 copies of the coupled station-memory map and subject-row update. Lock the completed behavior first, commit the correctness slice, then mechanically consolidate into one local pure projection within the existing serialized store. No new module, transaction owner, scheduler or ledger. All callers migrated together; 97 public regression tests passed before and after, and the lead's 55 store tests passed.

### D55 — Stop relying on unproved OS-job cleanup

Actual passive cleanup did not prove the exit condition. A later exact active bootout returned while the controlled child remained live (`STAT S`, `PPID 1`) and its heartbeat advanced from 1,067 to 1,930. Stop further OS-job experiments, remove their unsupported implementation/tests/assets, and retain failed roots, claims, plists and logs. Disappearing service labels or process existence alone are not proof of stopped work. The [historical crash plan](controlled-terminal-crash-plan.md) is superseded, not a passing guarantee.

### D56 — Recover only the known private fixture without PID authority

The lead verified the exact active failed fixture's owned 0700 root/home, regular 0600 single-link heartbeat and live command. Preserve its heartbeat with exclusive copy, then make only that private heartbeat 0400. The known fixture's next synchronous write failed and it self-terminated; its exact PID was subsequently absent. No persisted-PID/group signal was sent. `test-os-active-backstop-xiFSQG/fixture-io-recovery.json` records recovery; its retiring claim remains. This is an exceptional recovery record, not successful OS custody proof or the new normal cleanup protocol.

### D57 — Scope the replacement lease to cooperative terminal fixtures

Use the existing authenticated supervisor socket and receipt owner for explicitly registered, responsive terminal fixtures, not a second guardian, ledger or service. Preserve original Pi bytes through an owner-selected root-local Bun preload shim and a fresh allowlisted environment. Exact incarnation/request identity, 3,000 ms monotonic validity, 500 ms renewal, a 1,000 ms request/body deadline and one physical flight fence late results. Guardian exit/stop revokes synchronously before drain; matching natural/cooperative release is accepted after revoke. Missing release or controller loss retains evidence. Astra's [follow-up](reviews/astra-controlled-fixture-lease-followup.md) approved the scoped plan conditional on bounded real execution. Arbitrary/detached/unregistered descendants, blocked or malicious event loops and universal simultaneous hard-loss cleanup are not promised.

### D58 — Keep daemon conversation custody distinct

Normal PRs, Backlog, Day and Workers sessions use the daemon's conversation child/process-group owner and bypass the acceptance terminal. Do not globally replace their fake-model runtime or attribute their custody to terminal lease tests. Their real station actions, restart and daemon cleanup must be executed separately; lease evidence applies only to explicit terminal launch fixtures.

### D59 — Preserve uncertain teardown roots

A failed owner cleanup must retain its private root and custody evidence rather than delete the files needed to investigate. Align the world cleanup contract test with that safety behavior; joining all cleanup callbacks remains required. The lead ran both world tests and full types after correcting the expectation. The earlier whole-suite failure is retained and a final whole-suite rerun remains required.

### D60 — Preflight every real factory and generated node before startup

A stale disposable profile changed only the legacy `execution.machine` facade after Workers began consuming its authoring owner. It briefly chose shipped Zellij and created `sess-8cad2345-7996`. Only that exact session was archived/deleted and the private root stopped; no broad shared namespace inspection or cleanup was performed. The failure and private artifacts remain under `private-owner-smoke-21`. Always compose through `createWorkflowExecution`, then load all six real lab factories and one generated node and require their exact private namespace/host before daemon startup. A responsive health endpoint alone cannot establish this isolation.

### D61 — Whole-suite process failures are delivery blockers

Run `closing-all-tests-05.log` passed every examples/stations/machines/UI shard but failed seven core process cases: six supervisor socket startup deadlines and one missing-release setup deadline (3,685 core pass, 7 fail; 11,878 total pass). Types, boundaries/runtime and both renderer builds passed. Preserve the red log, diagnose at the process owner's interface and add a regression at the actual failing seam. Focused lease proof does not excuse broader ordinary-terminal failures, and no timeout widening, skips or load-only dismissal is accepted. Final-source whole checks must run again after repairs and latest-main rebase.

### D62 — Reject redirect escape at the lab fetch boundary

The automated warning was confirmed with owned loopback redirect/destination servers: validating only the initial private URL permits native fetch to follow a redirect to a different destination. The lab fetch adapter now forces manual redirect handling and refuses redirects, preserving private host/port and GET/HEAD admission. Two observable loopback regressions pass and the disallowed destination stays untouched. This is a lab external-port correction, not a production networking policy change; final materialization and source-frozen checks remain required.

### D63 — Commit the previously probed Start recovery sequence

The independent accounting review had executed successful Linear update → failed source catch-up → restart, but its probe was not a committed regression. Add the same outcome through the existing Backlog factory/source ports: original assignment completes with one delegation/receipt and no repeated outside update. No production seam or accounting change. The lead's 15 Start/source tests passed with 81 assertions and committed the regression as `70de10e80`.

### D64 — Observe readiness within the original deadline even without watch delivery

Startup used the same watch-only pattern that had missed ordinary shutdown. Add a required-timer bounded read-only socket check alongside watch delivery, capture private 0600 startup output, fence late exit callbacks, and retain roots on owner-acquisition failure. An inert-watch/testClock case proves admission and separately the unchanged 15,000 ms refusal. Natural release tests probe their predeclared file within the original five-second bound rather than depend solely on directory events. Ordinary acceptance also restores valid PATH executable admission (`sh`); controlled fixtures still require exact absolute allowlisted programs. Full run 06 closes every run-05 startup/release failure and executable gate 06 passes 176 tests with 11 explicit environment skips. Its five copied-source checks failed on the then-missing fetch helper; the corrected copy passes all nine focused lab tests. Final whole checks remain required.

### D65 — Bound diagnostics without creating another logging owner

A detached supervisor must outlive its launching CLI. Keep direct private 0600 file output rather than parent-owned pipe drains or another logger process. Fix the actual whole-file memory read with descriptor-first owner/mode/inode validation and a maximum 4,096-byte tail read. A finite child emits >1 MiB, and another creates a sparse file beyond Bun's whole-file buffer ceiling using <1 MiB allocated blocks; both are joined and yield their bounded tail marker. Retained local logs are explicitly uncapped on disk, like daemon/Vite logs. Independent review approved the read repair and withdrew the physical-retention policy finding; no credential disclosure was observed.

### D66 — Bind the runtime actually executing the lab, not one machine's install path

Unconditional tests and the CLI hardcoded `/opt/homebrew/bin/bun`, which is absent on Ubuntu and setup-bun macOS runners. Select and validate canonical `process.execPath` through one lab runtime adapter, reuse the existing `bunVersionRefusal` owner, and derive a fresh PATH from that executable plus system directories. Preserve Pi bytes and exact controlled runtime admission; no platform skip or older-runtime fallback. A CLI receipt watch had the same missed-event issue: add read-only 100 ms checks inside its original bounds, and choose the short proxy temp parent at composition for Darwin/other Unix hosts. The affected 37 tests, types/boundaries and fresh real restart/stop paths passed. The timed-out old root was authenticated-stopped and retained as failed evidence.

### D67 — Model the actual GitHub check read contract

The first actual recovery screenshot exposed `Unsupported GitHub PR fields`: the PR monitor requests `headRefOid,statusCheckRollup`, but the fictional port served only the GraphQL aggregate. Add that native CLI projection from the same fixture rollup/named contexts, rejecting unsupported state rather than assuming green. Its command-port/real decoder test went red/green; scoped lab/redirect/check tests passed 13 cases. Fresh root `recovery-checks-final-35` displayed one live passed check and repeated both actual phone Verify flows with one outside write each, empty console/page errors and clean stop. Older screenshots remain historically successful recovery evidence with their check-metadata defect explicitly labelled.

### D68 — Require actual uncertain phone controls, not a healthy row or fixture screenshot

Desktop positive native-source reconciliation and phone healthy desks do not establish that the uncertain phone control fits and works. Execute both PR and Backlog negative and positive Verify on the actual 390px TendApp, keep notices/buttons within the viewport, prove no duplicate native review/comment and capture console/page-error outcomes. Fresh roots `recovery-phone-final-34` and corrected-metadata `recovery-checks-final-35` satisfy that scope and stop cleanly. The independent first-root console capture gap remains documented rather than rewritten; later fresh captures close it.

### D69 — Prove kernel identity recovery only on new finite children first

Historical controllers lack usable retained handles and independent close routes. A file-based, independently reviewed one-off proposal uses same-FD authentication, kernel audit tokens, token-bound signal/identity, process-bound exit observation and finite parent/helper budgets, with no saved-PID/group signal or OS-job revival. Current-host nine-case proof on newly owned finite children passed and was independently reviewed; it does not establish historical leaf custody or authorize historical retirement. Exact candidate roots are named, and the missing-grandchild-release root stays excluded until independent known-work exit evidence resolves it. All failed roots remain retained.

### D70 — Rebase the complete local implementation before its first push

Fetch main again and rebase instead of merging the base branch or rewriting a published feature. Main advanced by two conversation continuation/correlation commits to `093d33f43`; all 30 feature commits replayed without conflict and `git range-diff` proves every patch identical. Preserve old inspected hashes in historical reviews and record their current mapping in [integration-rebase-20261004.md](reviews/integration-rebase-20261004.md). Final whole-source checks and a new actual private-daemon/workflow run use the rebased source. The user's export remains untouched/untracked.

### D71 — Classify native GitHub vocabulary narrowly

The vocabulary gate correctly rejects station-related `context` names, but the new outside-service check projection needs GitHub's actual `contexts` and `context` wire keys. Classify only those native lines in the two exact adapter/fixture paths, as existing status-check decoding already does; do not rename the foreign protocol or exempt whole files. The vocabulary and real command/decoder tests pass.

### D72 — Await public completion evidence, not an earlier phase

Full run 07 exposed three synchronization defects. The codemode test treated idle as completed transcript reconciliation; it now awaits the public cursor-backed post-settlement snapshot. The publication test waited for a retirement marker after a transient custody rejection before admission; retry the same domain request/source manifest with `write:false`, a fresh outer invocation and no new sleep. Guardian-exit observation now checks its matching record under the original three-second deadline. A real post-rebase start also proved the final watch-only CLI socket wait could miss readiness; one required-IO watch/probe/cancel/join owner now serves both file receipts and serialized health checks within existing limits. Abort-ignoring IO is not promised a hard settlement bound. Independent readiness review approved the scoped repair; root36 remains failed evidence and root37 executes/tears down cleanly.

### D73 — Require and record the complete green branch run

After all source repairs, full run 08 passed 11,926 tests with zero failures, 142 explicit skips and 18 retained todos across 796 files. Executable gates passed 176 tests with zero failures and 11 environment skips. Full types, dependency/runtime ownership and both renderer builds passed; the interrupted build-chain notification was not counted as completion until those checks were rerun foreground and passed. No wider deadline, new skip or suppressed failure was used. Post-PR no-comments cleanup still requires its own verification.

### D74 — Retain old failed owners under Brian's explicit disposition

Brian selected “Retain; finish PR (Recommended)” on 2026-10-04 after being told three older private test controllers cannot be safely certified for forced cleanup. Leave their owners, claims and evidence untouched; [Safely retire retained failed private lab owners (RE-02)](issues/02-retained-private-lab-owners.md) records the separate human disposition. This removes that historical cleanup question as a gate on the already verified Rules Engine PR, not as an assertion that any owner or unknown descendant exited. Finish PR → requested no-comments commit → re-verification → required checks → normal merge. No historical force signal, installed-app update, ai-sharing mirror or devbox change is authorized.

### D75 — Open the PR before the requested comment pass

Publish only the verified feature branch and open draft [PR 516](https://github.com/brianjmeier/tend/pull/516), then load the exact public pstack skill/agent source. Comment Sicko removes 25 comment nodes without executable-token changes. Audit its three accepted our-code flags through one two-candidate architecture sketch, choose the smaller event-reference naming/predicate model, preserve ordered state hashes and all bounded checks, and commit separately. [The pass report](reviews/no-comments-pass-20261004.md) records deletions, zero restorations/suppressions, flag fixes and verification.

### D76 — Observe exit and migration completion at the public boundary

Post-pass runs found ambiguous post-stop saved-PID probes and a usage-limit test treating idle/handoff-sent as finished migration. Replace descendant probes with retained real child-handle exit receipts and joined inherited pipes; remove redundant teardown signals to stored groups and retain unverified roots. Await public prompt admission before the mid-turn reset test, with injected-clock retries and unchanged owner behavior. Production lifecycle/policy is unchanged. A separate strict fixture admission refusal remains unproven: code-0/signed release is not first-ACK proof, diagnostics were removed, and no lease deadline or safety gate was relaxed. All intermediate failed logs remain.

### D77 — Reverify clean source after every requested cleanup

Final clean run 13 passes 11,926 tests with zero failures, 142 explicit skips and 18 retained todos; gates pass 176 with zero failures and 11 environment skips. Full types, dependency/runtime boundaries and both renderer builds pass. GitHub jobs never started because account payments/spending blocked runners; no settings or permissions were changed, and hosted CI is not labelled green. Existing repository rules remain enforced by the normal exact-head merge operation; any rejection is not permission for an override route.

### D78 — One requested simplification pass, without rewriting published history

Brian requested latest-main rebase and `/simplify`. Fetch confirmed main `093d33f43`; rebase was a no-op at feature `43d976a27`. Four read-only quality angles yielded six accepted small cleanups: shared unresolved-effect predicate, private assignment custody, exact manual key codec, reused per-path publication queue, chunk-discarding guardian stderr and joined independent lab preparation. Skip the broader public generation query; keep phase-specific guards and finite coverage unchanged. Local follow-up verification passes 11,927 tests and 176 gates, full types/boundaries and both builds; [the pass record](reviews/simplify-20261004.md) records scope, commands and failures. Changes remain uncommitted; no push or merge was requested for this pass.

### D79 — Preserve test custody while repairing observable completion

Actual gated simplification checks found three watch/log assumptions: stop receipts could exist without watch delivery, replacement could miss the marker, and replacing a log with a directory did not guarantee a later write. Reuse the existing bounded readiness owner within the original deadlines, exercise a real private Vite transformation to trigger the failed write, join/cancel the request, and delete test root/environment only after verified completion. The fresh five-file ownership run passes 33 tests. Earlier root `test-replacement-1FU2Ue` lost its control directory through the old failed teardown; authenticated stop reports an owner ENOENT, not complete retirement. Retain its evidence without force signals and track separate human disposition under RE-02; Brian's previous three-root retention decision is not broadened silently.

# Shared Rules Engine and station rollout

## Context

The PRs station missed new work because it credited a whole PR head rather than the obligations a worker saw. Four working prototypes converged on pure TypeScript obligations. Candidate C caught an additional interleaving bug and accumulates reports; B supplies stable GitHub review/comment/event identities. Brian chose those behaviors and requested a clearly named, genuinely generic library, adoption across stations, and validation by running another isolated setup.

PR 514 is now in main. The research branch was rebased onto main `0c74dfc89`, preserving its four commits and leaving the user's exported transcript untouched. Baseline: 3,374 examples pass, 5 skip, 0 fail; examples types, dependency boundaries and runtime ownership pass. C remains a behavior reference, not a safe cherry-pick: it predates main's release handling and comment cleanup.

## Authorization and fixed decisions

Work autonomously; keep the plan and every material decision in files; have Astra review this plan before source implementation; independently review the finished work; open one PR when verified. Apply the requested cursor/plugins pstack no-comments skill **after** opening the PR, commit that pass, reverify and update it. Brian's latest instruction authorizes continuing through all goals, testing and merge of this PR after verification; [goals.md](goals.md) is the completion checklist.

Do not push main directly, mirror ai-sharing, contact dev-brian, change the installed app, or write `~/.config/tend/`. Only the verified PR merge is newly authorized. Read the module-design skill from ai-sharing only. Do not commit the user's exported transcript. Use existing dependencies; any optional Prolog dependency stays in an isolated diagnostics setup, not root/core dependency or station view bundles.

Accepted behavior:
- A held fixer wakes for new obligations. Self-review stays in PRs and never credits fixing.
- Red CI is identified by head. Fix with nothing owed remains refused.
- Old memory keeps its existing policy coverage until its head changes; no mass restart on upgrade.
- Never prune discharged history. Retention and applicability are separate: keep all scope/identity receipts, but a PR receipt does not cover unrelated heads. Backlog can deliberately choose a durable scope.
- Capture obligations before asynchronous execution. Reports discharge only that assignment, never work that arrived while it ran. Reports accumulate rather than replace earlier receipts.
- Keep both finite snapshot checks and bounded sequence walks.
- Prolog is a read-only, on-demand/offline explainer; TypeScript remains the policy authority.
- Initial delivery includes PRs, Backlog, Day and Workers. Other suitable policies follow; do not turn validation, auth, resource lifecycle or every conditional into rules.

## 1. A pure engine, one execution runtime

Create `examples/stations/brian/lib/rules-engine/` with a small public entry. Reuse/move the existing pure predicate evaluation and finite-model checker from `lib/lanes/rules.ts` and `check.ts`; no second matcher. The public interface supports both:
- snapshot policies: declared named checks evaluated over arbitrary facts, yielding a decision and ordered evidence;
- obligation policies: the same checks plus opaque route/scope/identity declarations and a pure history ledger.

A caller supplies facts and policy, not worker memory. The pure state contains route generations, assignments and retained scoped receipts, never sessions, checkouts, timers, report bodies, capacity, GitHub types or IO. The engine exposes evaluation/explanation and pure begin/complete/reopen transitions. Explicit reopen advances a generation while retaining the old receipts. No module globals or RulesEngine class forwarding existing functions.

Keep `makeLaneStore` as the sole execution/scheduling/persistence owner **for lane-based consumers**. Day's existing report claims and Workers' monitor/lifecycle owners remain independent executors of pure policy decisions. Its existing source/build, `LaneIo`, lane work callbacks, switches, ordering, capacity, roster, reports, retry and release semantics remain. Add one typed bridge to capture an engine assignment at the start snapshot and complete it on the domain's handled outcome. Persist engine state alongside existing memory. Start failure, questions, holds, explicit release/post and cleared/undo paths must be deliberately mapped; none may delete historical receipts. Other stamp-based lanes continue to work during migration.

The runtime bridge has one perform/record-outcome route for both scheduled work and direct actions; PR direct review starts/moved-head Post, Backlog delegation and Spec relay cannot bypass it. An ordinary relay/answer does not refresh an assignment with newly arrived debt. An explicit re-spec relay starts its new generation. Ready-to-Push is a continuation: retain the original assignment/receipt token so Push at the reported new head credits only its original IDs, never current-source debt. Drafted reviews retain their assignment until Post; a moved-head Post starts a new assignment. Failed starts do not fabricate credits, and refused presses restore prior policy generation with the existing before-press rollback.

Expose a pure evaluation carrying decision, ordered check evidence, owed/assigned/satisfied identities and an exact opaque assignment. The runtime performs side effects under its existing serialization, then sends a pure begin/complete/reopen event through the station-owned bridge. Completion supplies its explicit policy scope (a pushed fix can finish at its reported head) and idempotently unions captured IDs. The engine contains no domain report or worker type.

Runtime selection, press admission, visible refusal and diagnostics consume the same evaluated policy. Avoid an engine wrapper sitting beside an unchanged, independently authoritative `Lane.rules` list. Station policy owns domain identity, legacy coverage and reopen semantics.

## 2. PRs and Backlog

### PRs

Primary paths: `stations/prs/{facts,rules,lanes,memory,store,view,station,model,properties}.ts`, the matching testing factories/scenarios, and source-local view/desk files only where explanation presentation needs them.

- Preserve main's current `Queue` union/`queueOf` and release behavior. Add native latest-review ID, thread/latest-comment ID, queue-removal event ID and relevant re-review comment ID to `PULLS_QUERY`, `PullNode` and `factsOf`; model them honestly in both fake GitHub builders, with stable commit/submission/event times.
- Declare promotion, conflict, red CI, change request, author-awaiting thread and queue-drop obligations in PR policy. Scope receipts by the PR head where today's semantics require it; conflict identity additionally includes the base tip. Keep all historical scopes rather than globalizing coverage or throwing old scopes away.
- Fix and review credit are independent. Repair the same-head re-review loss with a review-ask identity, while preserving held-reply behavior and claim/ADR/CI gates. Self-review retains its independent session, Review action and internal report route.
- Domain legacy coverage must match **rebased main**, not C's old assumptions: old cross-lane head credit remains for migrated memory until head movement, and queue removal remains an old-policy bypass. New memory uses lane-specific credits. Add explicit fixtures proving migration does not spawn every old PR.
- Rows/diagnostics explain the actual owed/handled work and holds from the evaluation, without a second reason registry.
- Reuse C's scenario and lifecycle checks deliberately. Update properties to once per obligation, not weaken them to excuse new stalls. Mutation comparisons must still catch old head-only rules, wrong base identity, mid-run discharge and last-report overwrite.

### Backlog

Primary paths: `stations/backlog/{rules,lanes,memory,store}.ts` and its existing integrated harness.

Backlog is a genuinely different lifetime: spec and start completion are durable across ticket edits/comments. Text edits still mean Changed since spec, not a new automatic spec or start. Use an explicit spec generation advanced only by existing Spec/unclear paths, and a durable start obligation per ticket. Retain receipts on reopen; do not erase them. Use existing ticket/comment identities. Preserve Now/mine/unblocked/spec requirements, manual Start overrides, builder holds, Workers-owned delegated sessions, `needsWorker:false`/`ownsSessions:false`, and the `afterAct:'read'` fence.

Acceptance includes automatic/manual spec, durable completed start, comment-only changes, explicit re-spec/unclear, delegated ownership and same-tick source freshness.

## 3. Day and Workers

These policies constrain the engine before the PR integration is finalized: no branch/checkout/worker prerequisites may appear in pure evaluation.

### Day

Use existing `night.ts` checks/held decisions and `report.ts` claim/due decisions as the first meaningful snapshot/obligation adapters. Preserve their attention/scope/provider semantics, delivery ownership and report claims; do not redesign Day, introduce a model in deterministic decisions, or move authorization into the engine. Characterize current ready/held/claimed/already-sent behavior through the existing integrated Day harness, then route those decisions through the shared interface.

### Workers

Begin with the strongly integrated tidy proposal policy (`tidy-proposals.ts` standing/record/suggestion decisions). Characterize monitor eligibility/news/pause decisions in `monitors/monitor-runner.ts` before adapting them. Preserve existing durable supervisor notification claims; do not replace their persistence or delivery protocol. Workflow accepted-launch landing selection is another substantive consumer: preserve stay-history dedupe and the ability to hop without an existing arrow (current workflow intentionally authors that arrow). Do not add a graph-validity rule that changes workflow behavior.

Acceptance includes a held/eligible tidy action, repeated notice dedupe, pause/resume and new monitor information, and workflow landing/replay without requiring a pre-drawn edge.

## 4. Other reference stations

The inventory has eight stations: PRs, Backlog, Day, Workers, Pantry, Retrospective, Shells and Tunnels. Workflows are Workers-owned, not a separate station.

- Pantry: adopt explainable lease placement/capacity and queued-to-ready eligibility. Keep TTL expiry, idle stop/destroy, subprocess jobs, database provisioning and resource release in Pool/IO owners.
- Retrospective: adapt the existing friction-request begin/reuse decision keyed by request ID and preserve manual Run/Discuss session reuse; invent no automatic retrospective scheduler.
- Shells: explicit spawn only, no substantive policy to migrate. Record this omission and retain behavior.
- Tunnels: its connection/mail retry backoff belongs to the adapter; no independent obligation policy was found. Record the omission rather than wrapping one timer conditional in the engine.

No station name branches in the engine. Each station composes its own declared policy and external adapters once.

## 5. Read-only explanations and Prolog

Expose explanation through each migrated station's existing action surface and normal UI where appropriate. The user and authorized agents reach the same diagnostic action. It captures resolved checks, obligation standings and applicable receipts; it never calls lane work, start/wake, GitHub writes or settings changes.

Supported what-if changes are declared by the owning station. Re-evaluate copied inputs through the same TypeScript policy so a hypothetical press recomputes its switch/question/give-up effects correctly. Do not blindly lift frozen holds or manufacture contradictory source facts.

The optional SWI-Prolog adapter consumes this neutral evidence and computed alternatives, not a second encoding of PR detection or migration. Lazy initialization stays outside ticks and station view bundles. Only fixed typed query choices are exposed; quote/serialize text safely, bound snapshot/query/results, and avoid an unbounded memo cache. Run its executable proof from an isolated diagnostics package with pinned dependency, without installing it into the root app or changing the live setup.

## 6. A separate, source-matched runnable setup

Add a reusable local validation launcher under `tooling/verification/` and fixtures/evidence under this feature's validation area, using existing daemon/preview infrastructure.

- Copy/materialize the **actual updated Brian station factories** into a disposable configuration, then compose their required IO with fictional GitHub/Linear/calendar/provider inputs at the external seams. A lifecycle fixture called Workers is not evidence that Brian's Workers controller ran; no `sourceOverrides` bypass or mocked owned logic.
- Use a separate socket and private roots. For a local daemon, state is derived from the socket directory: do **not** pass the local-refused `--state-directory` option.
- Terminal isolation is separate from state isolation. Use the receipt-authenticated private acceptance-process owner for explicit terminal launches; persisted PID files are observational, never signal authority. Its cooperative fixture lease is bounded by [the reviewed lease plan](controlled-fixture-lease-plan.md). Normal station conversations remain under the real daemon conversation owner. The stock Zellij runner override does not isolate `attach()`, so do not use it or claim takeover coverage. Never address daily-driver terminals; browser/chat/controller proof explicitly excludes interactive terminal attachment.
- Launch the actual daemon/controller graph and actual renderer. Prefer the supported source-local mobile DEV entry (`/?unpaired`) with `TEND_LIVE_SOCKET` and a strict loopback-only private port; use `tooling/verification/desktop-preview.ts` when native-shell validation is needed. Do not use the stale renderer `live.html` or substitute visual fixtures for running controllers.
- External models/services may be controlled adapters. Real station logic, real engine, real file persistence, real daemon wire, real program/terminal lifecycle and real UI remain wired together. Launch configuration refuses installed roots, remote hosts and live service credentials. No live setup data is copied.

Execute scenarios, not merely inspect files: conflict after base movement, new review/thread/CI/drop after handling, mid-run arrivals, cumulative history, restart/migration, Backlog durability/re-spec, Day ready/held/report claims, Workers tidy/monitor/workflow gates, Pantry queued readiness and Retrospective reuse. Read back ordinary snapshots/actions and capture focused UI/log evidence. Teardown only exact owned processes/paths; keep commands for Brian to start, exercise and stop this setup himself.

## Astra review corrections (2026-10-03)

The first read-only review is in `reviews/astra-plan.md`. All five findings were checked against current owners and accepted as plan corrections; none requires a new product ruling.

### Assignment identity and report correlation

Every modern assignment has a durable unique ID and immutable route/generation/scope/captured obligation IDs. Bind it to the accepted execution and expose it in the station-authored brief and report contract. A report must identify the assignment, not merely the reused conversation. Validate correlation **before** any review/GitHub effect or credit. Mailbox codecs retain that identity across restart. Duplicate terminal reports are idempotent; delayed A after the session starts B cannot discharge B. Ready-to-Push and drafted-to-Post are explicit continuation phases of the same known assignment, not permission to credit current debt.

Missing identity is accepted only for a specifically marked migrated legacy execution while that legacy binding stands; modern missing/unknown/stale identities cannot silently become whole-head coverage. Old queued envelopes get an explicit legacy migration path. Update PR and Backlog report schemas/codecs, brief builders, mailbox envelopes, stored execution correlation and test factories together. Add delayed/duplicate/reordered reports across session reuse and daemon restart to sequence and real-run tests.

### One durable commit path

Serialize state transitions and whole-file persistence in the existing lane store. Compute each transition against current state; persist before publishing the new durable state/acknowledging the outcome. Atomic rename alone is not ordering. Refused-start rollback restores only that operation's transient press/instruction/generation changes and unions/preserves all intervening history, sessions and unrelated completions. A failed durable write refuses the operation and leaves a recoverable state; it cannot let a worker start on an uncommitted assignment. Test controlled reversed write completions, write refusal/retry, concurrent action/report settlement and restart. No second persistence writer or global transaction registry.

### Re-review source retention

Add native request-event IDs and comment IDs, but also expose valid relevant asks independently of the moving latest-review timestamp. Existing author/mention/natural-language validation stays. Assignment receipts decide which asks were covered; domain-owned legacy/external-review coverage is explicit. A request arriving during review A remains owed after A posts and after refresh, even though its timestamp is earlier than A's submitted review. Test the held-reply counterpart and avoid losing an already-observed outstanding identity because a bounded source window advances.

### Accounting transition inventory

| Existing route | Accounting meaning |
| --- | --- |
| Scheduled fix/review/spec start or wake | Capture, durably bind and dispatch a new assignment |
| PR self-review delivery starting a fixer | New fix assignment; self-review credit remains separate |
| Post at a moved head | Fresh review assignment on that head |
| Spec with explicit new words to an existing session | Reopen spec generation and bind the accepted re-spec relay |
| Ordinary answer/relay | Continue the frozen assignment; do not capture new source debt |
| Ready followed by Push | Continue and credit the original known IDs at the completion scope |
| Drafted review followed by Post | Complete its captured assignment; a newer ask remains owed |
| Backlog Keep / specced / accepted delegation | Explicit completion through the same bridge, without pretending a worker reported |
| Failed/refused work | No credit; recover/restore only its transient state |
| Duplicate/stale queued report | Validate correlation; acknowledge safely without new effects/credit |
| Stop/cleanup/clear/reopen | Preserve all historical credits; explicit reopen changes applicability, not history |

### Real-run isolation and bounds

Use the private real-child terminal and `pi({ executable: tests/acceptance/agents/fake-pi })` with the reviewed absolute Bun path; runtime station sources may not import `tend/testing`. Launch the real `sidecar-entry.ts` with owned socket/stations and genuine generated Linux artifacts, and the source-local mobile DEV renderer with explicit `TEND_LIVE_SOCKET`. Build absent artifacts; never assume a cache exists. Explain what browser proof does not test: SSH, sealed/native bridge, PTY takeover, macOS chrome or a physical phone.

A synchronous SWI query cannot be interrupted by a Promise timeout. Keep Prolog in the standalone offline diagnostics process or a lazy owned worker that can be terminated/joined; never promise a JS timer bounds work on the daemon thread. The diagnostics package is separate from the station import graph. Any missing/broken Prolog runtime must leave ordinary station execution unchanged.

## Source-hosting correction discovered during execution

The integration suite caught a generic hosting constraint before local proof: shared files under an explicitly linked `lib/` directory are each treated as an independent file anchor. A nested work-runtime module importing a sibling Rules Engine directory then fails the package-manifest projection bound, even though both are inside the same authored directory link. This is not a PR-specific path or a reason to duplicate/flatten the library.

Fix the source owner narrowly: retain the declared linked-directory logical/physical scope during collection and use it only for anchors actually inside that same scope. Independent file links and independent directory roots retain their boundaries; relative/absolute escapes, package/UI resolver conditions, collision checks, immutable capture and transfer budgets remain strict. Add real collector/rebuild tests for sibling modules inside a declared directory and negative escape/file-anchor cases. Run the actual reference-station source-transfer gates and independently review this generic admission change.

## Executed counterexamples and closing repairs

The private daemon run found failures that static checks and targeted suites missed. Stop short of delivery until their owners close them and a fresh source copy reproduces the repaired behavior:

- A completed retained PR session receiving a word-bearing Fix with newly owed debt must capture a new assignment before dispatch. Ordinary words during an active assignment still continue that frozen batch. Never hide station instructions in the person's prompt.
- Renderer presentation imports must not drag backend report/retry operations into the UI action surface. Split presentation at its real seam; do not grant privileged actions just to silence the callability gate.
- Discovery-worker cancellation during owned shutdown must join the child without converting expected interruption into a cleanup error; preserve real worker/finalizer failures.
- Retrospective publication and its worker roster share one private state directory. The ordinary publisher must create state compatible with the roster, with atomic ordered writes; never repair permissions in a fixture to conceal the production defect.
- Day's persisted double-claim title must satisfy its decoder and survive restart. Bound the display title at its owning publication seam while preserving the full worker goal.
- Positive workflow proof must use the private authored terminal. If generated-node source cannot carry that adapter, find an existing honest public route or record the limitation rather than addressing stock terminal namespaces or adding a test-only bypass.
- Verify the automated historical Retrospective-explanation authorization hypothesis against actual request grants before changing behavior. Diagnostics do not gain authority from the existence of a run alone.

Re-run the repaired scenarios from a new lab root, not a restart of an older source copy. Keep failed-run evidence and record each verified disposition in the decision ledger.

## Closing-review corrections

The independent accounting review produced concrete owned-interface counterexamples. Treat them as required regression scenarios, not permission to replace the runtime:

1. Station policy declares which report kinds and phases its execution accepts. Admit those semantics as well as assignment/session identity before any domain effect. A Fix assignment cannot publish a review. Revising a held review can replace its draft, but only the explicit Post route may publish that held continuation.
2. Self-review delivery that starts new fix work uses the same durable capture/dispatch bridge even when a completed fixer session is retained. Ordinary mail for an active batch remains ordinary mail.
3. Uncertain settlement holds only its affected subject/assignment, preserving the claim before a possible duplicate effect. Continue other subjects in the same pass. Expose station-owned reconciliation through the normal action surface; only verified outside evidence or a verified `SettlementNotApplied` result may resolve the claim.
4. Manual PR Post persists its pre-effect claim and atomically commits captured credit plus draft removal after settlement. Reuse the existing bridge; no external publish followed by two unprotected memory writes.
5. Backlog's Start ticket-state update belongs inside admitted Start execution, after assignment persistence, not before press admission. Write refusal must leave Linear and Workers unchanged. Any unresolved effect on the same subject also blocks a different route's preparation; do not move the ticket before a later press refuses.
6. Complete nested GitHub comments/review-request connections before decoding a snapshot. The valid >100-item case must not permanently block the station or hide another PR's new CI. Preserve native identities and the completeness guard; paginate at the source owner and prove the actual reader, not just flipped fixture flags.
7. Old held assignment A cannot publish an unsolicited continuation at moved head B. Only a fresh assignment B captured by explicit moved-head Post or normal new review work may publish its initial result. Head movement alone creates no authority.

Night-on agent actions must not persist a proposal then fail when projection attempts privileged double-grant maintenance. Keep maintenance in Day's trusted lifecycle and projections safe for normal authorized callers.

The generated-workflow source constraint led to the reviewed [paired authoring plan](workflow-source-plan.md): one authoring instance supplies runtime machine and generated node source, preserving supported constructor options and refusing opaque custom runners. That general seam is implemented; source-contained private nodes are exercised before daemon startup and through real workflow actions. Do not independently replace the legacy machine facade or invoke shared terminals. Actual final-source proof remains a delivery requirement, not something source inspection establishes.

The lab review identified lifecycle races to lock down at the launcher owner: retain/join a Vite child even when readiness fails, and serialize or otherwise join a daemon replacement admitted concurrently with stop. Strict per-subcommand Git argv validation must reject exec-capable options and outside paths rather than rely on a command-name allowlist.

The Venn gate counterexample is a measurement defect: its helper ignored rendered `fill-opacity`; actual browser contrast meets AA. Correct opacity compositing with a regression and unchanged AA/nontext thresholds, rather than changing a passing visual or exempting a fixture.

Verify all repairs with red/green public-path tests, independent re-review and a fresh real lab run. The PR remains blocked until these guarantees hold.

## 7. Tests, review and delivery

Use behavior-first red/green scenarios and integrated owned modules with controlled IO only at external edges. Reuse the one test clock and required interfaces. Keep the full source-transfer and view-discovery contracts: this library must actually travel with authored stations and stay under view bounds.

After each wave run targeted suites and examples types. Closing gates: full example tests, relevant core/station/machine/UI and acceptance shards, check-types, check-deps/check-runtime, source collection/view builds, snapshot/sequence checks, and actual isolated daemon/UI/diagnostic execution. Fix failures instead of calling them preexisting.

`decisions.md` records each material choice and why, affected paths, review disposition and verification outcome. `validation.md` records exact commands/evidence and limitations. Update the canonical ticket with the authorized implementation scope while keeping its original research history.

Astra reviews this plan read-only before source changes. Verify each finding against real code and revise. Independent closing reviewers check module depth, migration/receipt invariants, security/explanation boundaries and real-run evidence. Review findings are hypotheses until verified. Open the PR only when source and runtime validation are complete; then follow the requested no-comments skill, commit the final cleanup, reverify and push the ordinary follow-up commit. Never force-push or enable premature auto-merge. Brian's later instruction authorizes a normal merge of this PR only after the completed goals and required checks; no daily-driver installation is authorized.

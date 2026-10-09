**Verdict: revise before implementation.** The architecture is viable, but five source-verified gaps need explicit corrections. These are static failure traces, not executed reproductions.

1. **P1 — Reports cannot currently identify the assignment they discharge.**

   Plan lines 20 and 31–33 require assignment-specific completion, but [`Filed`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/store.ts:34>) carries only lane/session. The [mailbox](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/mailbox.ts:23>) queues reports by session, and [settlement](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/store.ts:198>) reads current subject memory.

   **Scenario:** session S finishes assignment A; the first report settles, new work B wakes S, then another queued or delayed A report arrives. Completing “S’s current assignment” incorrectly discharges B. Candidate C’s [missing-brief fallback](</Users/brianmeier/dev/tend/.claude/worktrees/agent-a5653cd26e9e92cf2/examples/stations/brian/lib/lanes/memory.ts:140>) can additionally turn a second report into broad legacy coverage.

   **Smallest correction:** specify durable assignment identity, immutable captured route/generation/scope/IDs, and report-to-assignment correlation through brief/report/mailbox boundaries. Completion must be idempotent; absent identity must not imply legacy coverage except through explicit migration. Add delayed/duplicate reports after session reuse and restart to the sequence checks. Name report codecs and mailbox files in implementation scope.

2. **P1 — “Never prune” is not protected against concurrent persistence or rollback.**

   Plan lines 19–20 and 33 preserve history, but the store [publishes memory and starts an unsynchronized whole-file write](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/store.ts:77>). PR persistence uses separate temporary files and [atomic rename](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/prs/io.ts:38>), which prevents torn files but does not order writers. [`refuseStart`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/store.ts:263>) also restores an entire pre-press memory snapshot.

   **Scenario:** write A contains earlier history; concurrent write B contains an additional receipt. B renames first, A last. Restart loses B’s receipt despite correct set-union logic. A failed start can similarly restore memory captured before an intervening completion.

   **Smallest correction:** explicitly require one serialized commit path for lane memory and engine state, applying transitions against current state. Roll back only the failed operation’s transient changes, never retained receipts. Test reversed persistence completion, write failure, concurrent action/report completion, and restart.

3. **P1 — The proposed Zellij seam does not isolate attachment.**

   Plan line 97 permits configuring the existing runner/environment-directory seam. However, [`zellij()`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/packages/tend/src/terminals.ts:457>) hardcodes the normal socket namespace separately from the injected runner; [`attach()`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/packages/tend/src/terminals.ts:566>) returns that namespace directly.

   **Scenario:** preview spawn/list/kill use a private runner, but opening terminal attachment addresses `/tmp/tend-zellij-<uid>`. Private wrapper storage does not fix this.

   **Smallest correction:** select the already-proposed [real-child acceptance terminal](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/tests/acceptance/terminal.ts:8>) for controller proof, documenting that it does not prove interactive attachment. If attachment is required, isolate the complete terminal adapter—including `attach()` and terminal identity—not merely its runner.

4. **P2 — Adding re-review IDs alone still loses asks arriving during review.**

   Plan lines 43–45 promise same-head re-review and assignment-only discharge. Current [`factsOf`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/prs/facts.ts:152>) detects asks relative to the latest submitted review, and [`isRereviewAskOf`](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/prs/facts.ts:182>) excludes comments at or before that timestamp.

   **Scenario:** A starts a review; ask B arrives while A runs; A posts later. The next GitHub snapshot excludes B because its timestamp precedes A’s submission. Correct receipt accounting cannot schedule an obligation the fact extractor has erased.

   **Smallest correction:** expose relevant ask identities independently of the moving latest-review cutoff, then apply assignment receipts and explicit legacy/external-review coverage in PR policy. Add `begin(A) → ask(B) → post(A) → refresh → B still owed`, plus the held-reply equivalent.

5. **P2 — The bridge inventory misses existing execution and completion bypasses.**

   Plan line 33 describes capture around lane execution and completion on handled outcomes, but:
   - PR [self-review delivery](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/prs/store.ts:386>) directly starts a fixer.
   - [Post at a moved head](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/prs/store.ts:446>) directly starts a reviewer.
   - [Word-bearing presses](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/lib/lanes/store.ts:318>) can relay before ordinary admission.
   - Backlog [Keep](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/backlog/store.ts:111>) and [specced](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/backlog/store.ts:155>) establish completion without a handled report.

   **Scenario:** instrumenting only `tickLane`/`settleReport` leaves directly started work without assignments, or leaves a manually accepted Backlog spec owing automatic work.

   **Smallest correction:** enumerate these routes in a transition table before coding and route their accounting through the same bridge. Distinguish a new assignment, continuation of an existing assignment, and explicit completion without a worker. Preserve existing manual overrides and message delivery; do not silently turn every message into a new generation.

**P3 — Optional wording correction:** qualify “`makeLaneStore` as the sole execution/scheduling/persistence owner” at plan line 33 as applying to lane-based consumers. Day already owns [report claims](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/day/report.ts:103>), and Workers owns its [monitor runtime](</Users/brianmeier/dev/tend/.claude/worktrees/pr-conflict-rebase-rules-72d155/examples/stations/brian/stations/workers/monitors/monitor-runner.ts:145>). Later plan sections correctly preserve those owners. Sharing pure policy must not introduce another scheduler or duplicate their durable claims.

The remaining design choices are sound at plan level:

- The proposed pure evaluation/ledger boundary can be genuinely generic. Day’s held decisions and Workers’ tidy policy are useful early consumers; neither needs lane memory.
- Migration correctly targets rebased main’s cross-lane coverage and queue-removal bypass. C is not a migration implementation to copy: its accumulation retains only the current scope and its undo paths delete discharge state.
- Backlog’s durable spec/start semantics, Workers’ stay-history dedupe, Pantry’s resource-owner boundary, and Retrospective’s request reuse match the inspected source.
- The Prolog restrictions establish one TypeScript authority and bounded, typed diagnostic queries. No implementation exists here to validate serialization or isolation.
- The mobile DEV entry and socket override match current source. Source-transfer and view-build gates remain necessary; the view limit is 512 KiB.

**Assumptions and verification:** I treated the accepted decisions as authoritative and `0c74dfc89` as the stated integration baseline; remote freshness was not checked. I read AGENTS.md, rebuild-plan.md, module-design guidance, pertinent source, and candidates C/B. No files changed, builds/tests/installations ran, external services were mutated, or live setup/exported conversation data was inspected. The corrections above require engineering decisions within the accepted behavior, not new product decisions from Brian.
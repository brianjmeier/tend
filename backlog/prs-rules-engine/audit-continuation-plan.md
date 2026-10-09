# Rules audit continuation

Brian's 2026-10-05 instruction: continue from `tmp/handoff-rules-audit.md`,
with the lead planning and reviewing and Luna implementing. Work starts from
the handed-off `0e88f4a6f` in the Codex worktree on
`codex/rules-audit-simplification`.

The completed two-Astra audit is the architectural evidence. Success means
fewer caller decisions, fewer synchronized representations, and preserved
behavior. Rule-table count is not a success metric. All changes stay in
authored station code; the engine remains an optional local library.

## Sequence

1. **Direct local decisions.** Day report admission returns wait/start/resume/
   done directly, preserving its diagnostic checks. Workers monitor execution,
   notifications, and pause use ordinary predicates where no explanation is
   consumed. Retrospective returns a typed start/reuse decision carrying the
   selected run, shared with its read-only explanation.
2. **Captured execution admission.** Inspect the shared lane owner and PRs/
   Backlog consumers, then give Luna a concrete bounded change that removes
   caller ledger scans and duplicate invariant checks. Keep native-source
   proof, captured identities, held continuations, legacy distinctions,
   generation matching, and Spec baseline differences.
3. **Resolved Pantry placement.** Inspect selection and execution, then return
   the selected resource from one local placement decision. Preserve Pool's
   serialization, resource custody, readiness checks, and explanation behavior.

Each slice receives source review before the next implementation assignment.
Packaging `tend/rules`, unified workflow transitions, and the audit's unproven
cooldown/cache concerns remain future decisions.

## Ownership and bounds

- Luna owns only the production and caller-test paths named in each assignment.
- The lead owns this plan and the continuation review/verification record.
- Preserve existing edits and retained private lab evidence. No historical
  process cleanup, installed Tend, `~/.config/tend/`, ai-sharing writes, devbox,
  dependency installation, push, publication, or merge.
- Reuse the handed-off worktree's installed dependencies through a local
  `node_modules` symlink after confirming matching `bun.lock` bytes.

## Verification

Record the current caller-test baseline before each change. Add only meaningful
behavior coverage for exposed gaps. Review outcome precedence, explanation
agreement, persistence, and refusal boundaries. Run focused caller suites and
examples typechecking for each slice; run the full examples suite and required
boundary/runtime checks on the completed source. Report failures and limits
without claiming the handoff's prior test results as fresh verification.

## Progress

- Handoff and audit synthesis read; rebuild plan and module-design contract read.
- Continuation branch created from the exact handed-off commit.
- Slice 1 implementation assignment prepared.
- Captured execution/Pantry baseline: 166 tests pass, zero fail across the
  shared lane store, PR admission/obligations/recovery, Backlog, and Pantry.
- Slice 1 accepted after lead review: 32 focused tests pass; 587 full Day
  claim/resume results match the handed-off source exactly.
- Slice 2 accepted after lead review: 147 focused tests pass. Native proof,
  retained claims, source baselines, and durable effect transitions remain.
- Slice 3 assigned to Luna; closing verification follows its review.
- All three slices accepted. Independent closing verification: clean ordinary
  target results aggregate to 11,928 pass, zero fail, 142 skips, 18 todos after
  the unchanged UI timing sampler passed a separate UI retry. Full types and
  boundary/runtime checks pass. The review retains the sandbox failures and
  parallel sampler failure, exact commands, scope, and verification limits.

## Slice 2 implementation brief

Own `lib/lanes/store.ts` and its caller tests, `stations/prs/store.ts`,
`stations/backlog/store.ts`, and their existing behavior tests under
`examples/stations/brian/`.

- Give the lane owner a typed drafted-execution read that returns the selected
  assignment and session, or a legacy session, or a stale/missing result.
  It owns matching session, drafted phase, assigned status, expected route,
  and current generation. PR Post and modern Post recovery consume it;
  PR scope/head checks and legacy migration markers remain local policy.
- Give the lane owner manual completion selection: prefer a current held
  assignment, then a reservation, then the current modern binding, all for the
  expected route; otherwise consult its existing accounting policy and reopen
  only when no work is owed. Return an opaque effect identity alongside the
  selection so Backlog stops reading `engine.nextAssignment`. Preserve the
  existing durable `prepareManualEffect` and `completeManual` transitions.
- Give the lane owner session report lookup/admission so PRs and Backlog stop
  scanning its memories and interpreting bindings. Keep each station's report
  kind/head/authority refusal and existing error precedence.
- Consolidate Backlog's posted Spec memory update locally. Normal completion
  uses the pre-post subject plus returned comment; recovery uses the verified
  source comment prefix. Those baselines must stay different.

No new ledger, durable state shape, universal effect operation, callback mode
matrix, or removal of native proof. Review the fresh source against the
captured-A/newer-B, held continuation, legacy Post, write-before-effect,
lost-response restart, and unrelated-subject progress tests.

## Slice 3 implementation brief

Own `stations/pantry/lease-policy.ts`, `pool.ts`, and `pool.test.ts` under
`examples/stations/brian/`.
The discovered private-helper caller
`tooling/verification/rules-engine-prolog/index.test.ts` is also owned by Luna
for adaptation to the resolved placement/evaluation interface. Its unchanged
real offline SWI baseline passes all eight tests. The existing runtime is
reused locally after matching its lockfile; no dependency is installed.

- Move matching shared-instance eligibility and oldest idle-instance selection
  into the placement owner. Pass pool state, lease mode/schema identity,
  capacity, and the in-flight job identities; do not move jobs or effects.
- Return typed reuse/recycle decisions carrying their selected instance and
  prepare/wait decisions without an instance. Execution and explanation share
  this decision, with the existing explanation JSON projected from it.
- Return ready database decisions carrying their instance and connection,
  and configuration decisions carrying the actual refusal or settled result.
  Remove Pool's contradictory null/outcome guards after successful admission.
- Preserve all current check names, reasons, ordering, hypothetical capacity
  behavior, inclusive wait limit, shared/dedicated behavior, dirty reuse,
  oldest-idle ordering, restart readiness, configure request identity, and
  Pool serialization. Do not change provider cooldown or resource teardown.

Review at the Pool's public request/explanation interface. Add caller coverage
only where it proves candidate selection, execution/explanation agreement, or
refusal behavior missing from the existing suite.

## Rebase and publication continuation — 2026-10-06

Brian subsequently requested: “rebase the local version and push.” That request
authorizes publication to the existing PR 516 branch and supersedes the initial
local-only bounds above. The lead still reviews, verifies, and owns Git;
Luna still implements. Main's caller interfaces and regression behavior are
preserved during replay. A discovered linked-dependency transfer failure is
handled as a bounded generic collector correction, without moving any authored
workflow policy into core. The rebase report records conflict decisions,
changed paths, final checks, and the exact remote-head publication lease:
[`reviews/rebase-20261006.md`](reviews/rebase-20261006.md).

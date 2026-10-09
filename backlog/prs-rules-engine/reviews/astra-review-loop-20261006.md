# Fresh Astra review and fix loop

Brian requested an isolated Astra review/fix loop on 2026-10-06, a new Astra
for each round, and merge when Astra is satisfied. The lead owns triage,
independent verification, Git, and the normal merge attempt; Luna implements
only explicitly assigned fixes. Each review receives an exact frozen head/base
and no inherited conversation or earlier reviewer verdict. No installed Tend,
private retained-owner cleanup, dependency installation, or devbox work is
part of the loop.

## Round 1

Reviewer: `/root/astra_review_round_1`, `gpt-6-astra`, fresh context.
HEAD: `f8dc9843f36c48edd1541900098e26c6f5772b2c`.
BASE: `82a685d74254f13ebd2e8036f43c84ff19cffa6d`.
Verdict: **CHANGES_REQUIRED**, one confirmed P2 finding. The reviewer verified
HEAD before and after review and made no source or external changes.

The initial query selected `latestReviews(first:100)`, but the continuation
aliased full `reviews(first:100,after:$reviewsAfter)` history as latest reviews.
GitHub defines these as different connections: latest review per user versus
review history ([schema](https://docs.github.com/en/graphql/reference/pulls#pullrequest)).
The store passed the first connection's cursor to the second and interpreted
its returned historical rows as current verdicts. A local probe showed an old
CHANGES_REQUESTED review superseded by APPROVED creating false change debt.
A live GitHub cursor-portability experiment was not performed; rejection and
mixed history are alternative consequences, not claimed live observations.
The nested continuation and mismatch were introduced by this PR.

The reviewer found no other confirmed scoped blocker after substantive review
of accounting, receipt/admission, recovery, serialized owners, typed policies,
monitors, grants/workflow authoring, discovery, transfer, and proof quality.
Actual reviewer checks: 94 discovery/transfer tests, 171 focused policy/workflow/
lifecycle tests, eight Prolog tests, and boundaries/runtime passed. A broader
station/library selection passed 1,416 tests with four skips and three failures
in unchanged workspace-spare invalid-checkout cases, each with a Darwin
sandbox `confstr` warning. The lead reran that complete file with permitted
fresh private fixtures: **32 pass, zero fail**, no source change.

## Fix and independent verification

Luna changed the continuation to `latestReviews(first:100,after:$reviewsAfter)`.
Response shape, cursor checks, bounds, native identities, and effect/recovery
owners stay the same. The fake service now optionally chooses between distinct
latest-review and full-history datasets using the actual selected field.
Existing fixtures without that option retain their behavior.

The caller regression contains more than 100 latest-per-user reviews, a
chronologically older change request replaced by that reviewer's approval,
and a genuine current change on a later page. Before the production fix it
fails with both the genuine and superseded change debts (five pass, one fail).
After the fix only the genuine later change remains, and a sibling PR's CI
work still starts. This is consumer behavior, not a query-text-only assertion.

Independent lead run on the fixed source: **37 pass, zero fail**, 166
assertions across pagination, facts, obligations, recovery, and recovery-action
access. Dependency boundaries pass across 1,229 modules and runtime ownership
across 210 daemon modules. Examples types pass. `git diff --check` is clean.
The earlier full-suite/gate execution and its limits remain historical evidence
in the rebase record; this bounded query fix received affected checks.

Changed paths:

- `examples/stations/brian/stations/prs/facts.ts`
- `examples/stations/brian/stations/prs/pagination.test.ts`
- `examples/stations/brian/stations/prs/testing/tend.ts`
- This review record.

Evidence is retained under `.cache/astra-review-loop-20261006/`, including the
independent run, boundary/type logs, the immutable round-1 report, and loop plan.
The reviewer logs are `/tmp/astra-round1-{tests,discovery,extra,prolog,boundaries}.log`.

## Next round and merge condition

A NEW isolated Astra reviews the frozen candidate including this fix. No
reviewer is reused after a fix or head change. A satisfied local Astra verdict
is source-review evidence, not GitHub code-owner approval. The normal squash
merge is pinned to the accepted published head and respects repository rules;
no rule change, self-approval, fabricated check, or administrative bypass is
part of this request. Retained-owner disposition and optional library
packaging remain separate decisions.

## Round 2

Reviewer: `/root/astra_review_round_2`, `gpt-6-astra`, a new isolated context.
HEAD: `0b7624a90585d0856dff129422f2c710dd2690d9`.
BASE: `82a685d74254f13ebd2e8036f43c84ff19cffa6d`.
Verdict: **CHANGES_REQUIRED**, one confirmed P2 finding. HEAD remained exact
before and after review; the reviewer made no source or external changes.

The lane store deleted a completed envelope's durable claim before mailbox
acknowledgement. If acknowledgement failed, a migrated version-3 legacy
reviewer could accept the same queued envelope after restart and post the
same public APPROVE review again. The reviewer reproduced two posts through
the actual PR store and settlement path, using a private copy of the fixture
only to expose its acknowledgement port. A separate generic-store probe
also reproduced the failure.

No other confirmed blocker emerged from accounting, admission, recovery,
pagination, serialized owners, typed policies, grants, authoring, discovery,
transfer, or verification review. Actual reviewer checks passed 3,287
station/library tests with four skips and three failures in unchanged private
Git-spare cases containing Darwin `confstr` warnings. The additional discovery,
transfer, Prolog, readiness and ownership selection passed 129 tests with one
sandbox `EPERM` opening a private Unix listener. These were reported as
environment uncertainty, not claimed source failures. Both acknowledgement
probes failed their expected single-effect assertion on this reviewed head.

## Second fix and independent verification

Luna added an `acknowledging` phase to the existing persisted report claim.
Settlement and its successful follow-up finish before this phase is written;
the claim remains until mailbox acknowledgement succeeds. A matching replay
checks owner, lane and session, then retries only acknowledgement. Reconciliation
uses the same boundary, including retired outcomes whose live session has gone.
Ignored or stale envelopes retain their existing acknowledgement behavior.

Older `processing`, `committed` and `uncertain` claims remain ambiguous on
restart and block new effects pending reconciliation. A transient in-process
set permits the existing follow-up continuation while its own committed
report is active; it is empty after restart. No second durable ledger or
mailbox API was introduced.

The actual migrated-PR regression failed before the fix with two public posts
instead of one. It now passes after acknowledgement refusal, reboot and
repeated ticks. Other regressions verify one settlement and one follow-up,
the phase observed during acknowledgement, persisted committed claims on
restart, explicit acknowledgement-only reconciliation, retired reconciliation,
failed durable cleanup after acknowledgement, and the owner's disappearance.

Luna's pinned Bun 1.4.2 checks passed 91 lane-store/memory tests, 35 PR
recovery/admission/obligation/action-access tests and 72 Backlog tests. Examples
types passed. The lead independently ran the complete affected examples shard:
**3,743 pass, zero fail, five skip**, 15,916 assertions across 274 files. This
run also passed the previously environment-sensitive private Git-spare tests.
Examples types, boundaries across 1,229 modules, runtime ownership across
210 daemon modules, and scoped whitespace checks passed.

If acknowledgement succeeds but claim cleanup cannot be persisted, the
completion receipt remains retained: an absent mailbox envelope cannot prove
which acknowledgement completed. If the owning session disappears before
acknowledgement, the pending envelope and completion claim remain for explicit
recovery. Neither case retries the known completed effect or invents an owner.

Changed paths for this fix:

- `examples/stations/brian/lib/lanes/store.ts`
- `examples/stations/brian/lib/lanes/store.test.ts`
- `examples/stations/brian/lib/lanes/memory.ts`
- `examples/stations/brian/lib/lanes/memory.test.ts`
- `examples/stations/brian/stations/prs/recovery.test.ts`
- `examples/stations/brian/stations/prs/testing/tend.ts`
- This review record.

The immutable round-2 report and the lead's examples, types and boundary logs
are under `.cache/astra-review-loop-20261006/`. A NEW isolated Astra must review
the published candidate before the normal pinned merge attempt; the round-2
reviewer is not reused.

## Round 3

Reviewer: `/root/astra_review_round_3`, `gpt-6-astra`, another new isolated
context. HEAD: `42e4a33f8f8f3c69bf93c113789da4dbece0c2b0`.
BASE: `82a685d74254f13ebd2e8036f43c84ff19cffa6d`.
Verdict: **CHANGES_REQUIRED**, two confirmed, introduced P2 findings. HEAD and
clean tracked status matched before and after review.

After a completed public review, Review with instructions evaluated the
unpressed subject and relayed to the retained reviewer without capturing
fresh manual work. The next report was acknowledged as a duplicate without
posting a second review. The same sequence without instructions captured
valid manual work. Separately, the authored view simulated a press by setting
only `pressed`; it omitted `pressedFor`, which the manual-review obligation
requires. An externally reviewed same-head PR therefore lost Review from its
menu even though invoking that action directly created valid work.

The reviewer reproduced both through the actual PR fixture and menu consumer:
one positive control passed and two regressions failed. The lead independently
reproduced the same one-pass/two-fail result. No additional confirmed blocker
emerged from the complete scoped production and proof-source review.
Reviewer checks passed 3,395 station/library/discovery/transfer tests with four
skips and three unchanged Darwin Git-fixture failures; nine proof/ownership/
Prolog files passed 37 tests and failed four sandbox listener opens. Runtime
and dependency checks passed. Live services, installed-app UI and full
daemon/crash acceptance were not claimed.

## Third fix and independent verification

The inactive retained-session path now applies the actual lane-specific press
before selecting fresh authored obligations. It checks the existing lane rules
before capturing an assignment. Active assignments keep their existing relay
behavior, and ordinary words with no authored debt do not create work. The
assignment brief preserves prior queued instructions; newly entered words are
relayed separately once. Startup refusal restores the prior press state through
the existing failure path. No PR concept was added to generic lane code.

The PR view's hypothetical Fix, Review and self-review actions use the actual
lane-specific press transition. The menu regression opens the rendered row's
menu, dispatches Review through the actual station fixture, and verifies captured
work; a draft row still omits that action. The caller regression verifies a
fresh assignment, separate brief and user words, an accepted second report,
exactly two public posts, and credit for the manual review.

The lead caught a preservation error in the first unpublished attempt: Review
with instructions could capture new manual work after the PR became a draft.
An actual caller diagnostic produced two posts instead of one. Loading only
the exact published lane-store source in memory made the same diagnostic pass,
confirming the regression was in the unpublished attempt. Publication was held
until the generic lane-rule check and an owned caller regression corrected it.
The ledger's outstanding debt remains distinct from action eligibility.

The final focused, environment-scrubbed Bun 1.4.2 run passed 235 tests with
1,159 assertions and examples types. Independent lead verification passed the
complete affected examples shard: **3,746 pass, zero fail, five skip**, 15,928
assertions across 274 files. The original two reviewer reproductions, their
positive control and the draft diagnostic all pass: four tests, zero failures.
Examples types, dependency boundaries across 1,229 source modules, daemon
runtime ownership across 210 modules, and scoped whitespace checks passed.
These runs use fresh private fixtures and do not drive installed Tend.

Changed paths for this fix:

- `examples/stations/brian/lib/lanes/store.ts`
- `examples/stations/brian/stations/prs/view.ts`
- `examples/stations/brian/stations/prs/presses.test.ts`
- `examples/stations/brian/stations/prs/tend.view.test.tsx`
- This review record.

The immutable round-3 verdict, red reproductions, published-source comparison,
final reproductions, full examples run and type/boundary logs are retained under
`.cache/astra-review-loop-20261006/`. A NEW isolated Astra must review the next
exact published head before the normal pinned merge; no prior reviewer is reused.

# Station rules traced: implementation report

## Status

Stopped during slice 1 at the plan's explicit behavior checkpoint. The slice
is uncommitted; slices 2–5 have not started. No slice passed every gate, so no
commit was made. No push, dependency installation, external mutation, or access
to `~/.config/tend/` was performed.

Branch: `claude/station-rules-analyzer`. Starting HEAD: `25926f52b`.
The plan was not edited; its SHA-256 is
`7a51f177723307909b0fae629628cbff4e122c6f2d3082dd9bfab21c09386b16`.

Loaded `~/.pi/agent/skills/module-design/SKILL.md`, then
`~/.pi/agent/skills/deep-restructure/SKILL.md`. Read the station authoring and
domain documentation. The deep-restructure skill's independent review was
performed by a read-only reviewer before and after the port.

## Baseline and gates

Every Bun command ran with `CLAUDECODE` unset. Timings are elapsed seconds from
`/usr/bin/time -p`; independent gates ran concurrently.

| Gate | Baseline | Slice 1 |
|---|---|---|
| `bun test examples/stations/brian/lib tooling/station-rules tooling/check-station-rules.test.ts` | 787 pass, 0 fail; 49.06 s | 797 pass, 0 fail; 101.71 s |
| `bun test examples/stations/brian/stations/prs examples/stations/brian/stations/backlog examples/stations/brian/stations/pantry examples/stations/brian/stations/workers` | 2,098 pass, 4 skip, 0 fail; 79.29 s | 2,102 pass, 4 skip, 5 fail; 86.44 s |
| `bun run check-station-rules` | Pass; 5.79 s | Pass; 6.61 s |
| `bun run check-types:examples` | Pass; 11.00 s | Initial new-code error; 12.47 s. Fixed `PropertyKey` normalization to `String(key)`; retry passed in 11.23 s |
| `bun run check-deps` | Pass; 2.37 s | Pass; 2.51 s |

The PR property suite passed with its existing 15 s gates unchanged. Its three
large comparisons took 8.74, 9.12, and 8.48 s; fidelity comparisons took 2.83
and 0.76 s. No property assertions or station behavior tests were edited.

The focused new tracer/search tests passed: 21 tests, 56 assertions, 0 failures
(0.202 s reported by Bun). Native/traced result parity passed for every lane
rule at every possible state walked by both PR models (52.16 s). The reviewer
measured warmed `explainPr` calls at approximately 1.93 ms per PR.

Logs are at `/tmp/tend-traced-baseline-{0,1,2,3,4}.log`,
`/tmp/tend-traced-slice1-{0,1,2,3,4}.log`,
`/tmp/tend-traced-slice1-types-retry.log`,
`/tmp/tend-traced-slice1-red.log`, and `/tmp/tend-traced-slice1-unit.log`.
These logs are temporary; the outcomes and differences are recorded here.

## Slice 1 — tracer and unpruned search

Commits: none. This is work in progress awaiting the behavior decision below.

Ported the copied spike into `examples/stations/brian/lib/rules-engine/`.
`trace.ts` forwards reads through placeholder proxies without cloning the
subject, records runtime evidence, preserves repeated plain-object identity,
handles frozen data, and refuses plain-object/array writes. It is exported from
`index.ts`. `ReadValue` remains in `reads.ts` until slice 2.

`would-open.ts` now takes a required depth and performs bounded search over
state-changing sequences. It drops sequences containing an opening set already
found. Unlike the spike, it permits a move to repeat when it changes state
again; the generic increment-twice regression establishes why this matters.
PR explanations pass depth 2.

`prs/policy.ts` traces each lane predicate for explanation and uses unpruned
search. `prs/view.ts` traces the actual table-check predicate against its facts.
The unused `readSubject` seam was removed from `table.ts` and the PR view's
`on()` adapter. Generated reads and their tooling remain until slice 2.

Tests were written before implementation. The initial run recorded the missing
tracer module and old search-signature failures. The existing search test file
was ported from the supplied spike before changing the engine: retained outcome
assertions, removed relevance-pruning scenarios that the plan explicitly
retires, and removed assertions about evaluation counts/order. Added regressions
for move preconditions, a lane held solely by nothing owed, repeated moves,
depth limits, frozen descriptors, aliases, symbols, object input, and write
traps. Added `tooling/station-rules/prs-trace.test.ts` for full-model parity.
No tests were changed after implementation to accommodate a failure.

### Changed paths and line counts

Counts include the ported search tests. No complete files were deleted.

| Path | Added lines | Deleted lines |
|---|---:|---:|
| `examples/stations/brian/lib/rules-engine/index.ts` | 1 | 0 |
| `examples/stations/brian/lib/rules-engine/table.ts` | 5 | 5 |
| `examples/stations/brian/lib/rules-engine/trace.ts` | 97 | 0 |
| `examples/stations/brian/lib/rules-engine/trace.test.ts` | 89 | 0 |
| `examples/stations/brian/lib/rules-engine/would-open.ts` | 22 | 19 |
| `examples/stations/brian/lib/rules-engine/would-open.test.ts` | 40 | 25 |
| `examples/stations/brian/stations/prs/policy.ts` | 5 | 8 |
| `examples/stations/brian/stations/prs/view.ts` | 6 | 8 |
| `tooling/station-rules/prs-trace.test.ts` | 31 | 0 |
| Total implementation/tests | 296 | 65 |

Largest affected production file: `prs/view.ts`, 508 → 505 lines.
`prs/policy.ts`: 151 → 148. `would-open.ts`: 53 → 56. The new tracer is
97 lines. The 433-line static analyzer and 308-line definition resolver remain
unchanged because slice 2 was not reached.

### Existing behavior failures: required stop

The plan says: “if a slice makes an existing behavior test fail, stop and write
the difference into the report instead of editing the test.” Five existing
tests in `examples/stations/brian/stations/prs/view.test.ts` failed. Their source
and expectations remain unchanged.

| Assertion location | Existing contract | Traced output |
|---|---|---|
| Line 21, additional Facts-rooted row check | `fix.outstanding`, list length 1 | `fix.outstanding.length`, scalar value 1 |
| Line 58, board-row evidence | PR-root `gh.head` and `memory.mutedAt` | Facts-root `pr.gh.head`, `pr.memory.mutedAt`, plus `me` |
| Line 73, shown review row | `review.outstanding`, list length 1 | `review.outstanding.length`, scalar value 1 |
| Line 94, reviewed-here headline | `review.outstanding`, list length 0 | `review.outstanding.length`, scalar value 0 |
| Line 114, copied PR checks | Contains PR-root `gh.author` | Contains Facts-root `pr.gh.author` and `me` |

The root difference comes from tracing the actual closure `(f) =>
holds(f.pr, f.me)` rather than applying generated closure-root paths to the
separately selected `readSubject`. The list difference comes from recording the
property actually read (`length`). Native rule results matched throughout the
PR models; the observed failures concern the public explain evidence format.

A decision is required before resuming: may these existing explain assertions
be updated to the planned runtime evidence, or must their existing root/list
contract be preserved? Updating them without that decision would violate the
plan's explicit checkpoint. No later slice was stacked on this failing slice.

### Independent review

Fixed before the checkpoint: missing `preventExtensions` refusal, symbol-child
write escape, alias-root evidence, reflective existence checks invoking getters,
frozen descriptor flags, and search excluding repeated state-changing moves.
The public fixture tests cover these fixes.

Verified remaining tracer limitations are open, not silently accepted:

- `Object.isFrozen`/`Object.isExtensible` observe the extensible placeholder,
  which can differ from the real subject.
- Opaque Date leaves are returned directly: `Date.setTime` can mutate the real
  Date. The “throws on any write” requirement needs reconciliation with opaque
  non-plain leaves or additional enforcement.
- Function-valued properties bypass read recording; function-bearing facts
  need an explicit contract if supported.
- An accessor returning `this` or another already wrapped child can wrap a proxy
  again and break identity. Recognizing already-created proxies is the minimal
  proposed fix. No fix was made after the behavior checkpoint.

Current PR rules/model fixtures do not exercise these limits. Full-model parity
does not establish correctness for arbitrary subject shapes.

The reviewer also verified a generic search limit: coverage uses name membership,
so an opening `Increment, Increment` suppresses a different opening containing
only one Increment. Coverage needs occurrence counts when repeated moves are
allowed. PR moves are idempotent; they do not exercise this case. This fix and
its public behavior regression remain pending at the checkpoint.

## Slice 2 — retire generated reads

Not started. Commits: none. Deleted lines: 0. Gates: not run for this slice.
Purity sampling, fidelity tracing, READS deletion, lint-only analyzer reduction,
duplicate-name handling, and the immediately-invoked-block lint remain pending.

## Slice 3 — press skips

Not started. Commits: none. Deleted lines: 0. Gates: not run for this slice.
No press-skip decisions were made. The distinctions for `isUnreviewedAtHead`,
`isHandedOverOrPressed`, and Backlog's effect press remain pending.

## Slice 4 — obligations as the source

Not started. Commits: none. Deleted lines: 0. Gates: not run for this slice.
No owes/obligation decisions were made. The known `hasChangesRequested` versus
`changeRequestsAtHead` divergence and Backlog audit remain pending.

## Slice 5 — simplify and document

Not started. Commits: none. Deleted lines: 0. Gates: not run for this slice.
The closing exports/ambient-IO sweeps and both authoring-document updates remain
pending. The README's generated-read/search description will need updating once
the implementation is accepted; it has not been changed on a failing slice.

## Open questions and resume point

Resolve the five public explain assertions against the planned finer runtime
reads. Then address the reviewed tracer limitations, rerun every slice-1 gate,
and commit only after all pass, with the required Conventional Commit subject
and co-author trailer. Continue slices 2–5 in order, preserving the plan and the
property suite's 15 s gates.


## Resume — slice 1 completed (2026-10-10)

The reviewer ruling supplied by Brian authorizes only the facts-rooted evidence
expectations in the two view tests originally at lines 58 and 114. Those now
expect `pr.gh.*`, `pr.memory.mutedAt` and `me`, in the tracer's sorted order.
The list contracts at lines 21, 73 and 94 remain unchanged: reading an array's
`length` records the list itself with its length. A public tracer regression
covers both empty and nonempty lists. The existing tracer path assertion was
updated for that approved list contract and sorting; no station decision or
property assertion changed.

The resume also closed the prior review's pending issues: self-returning
accessors recognize existing proxies; frozen/sealed reflection mirrors the
source's descriptors before making the placeholder non-extensible; own callable
facts record evidence and refuse property writes; Date/Map/Set leaves protect
mutations, nested returned objects, iterators and callback arguments. Only
trusted built-in methods receive native receivers. Protected collection keys
are unwrapped for lookup, methods retain identity, and authored Date conversion
methods cannot mutate during evidence summarization. Generic non-native objects
with private/internal slots remain outside the supported native leaf methods;
the tracer is an authoring diagnostic, not a sandbox for arbitrary closures.

`wouldOpen` coverage now counts occurrences, so finding `Increment, Increment`
does not suppress an opening containing only one Increment. New tests for all
these issues were observed failing before each fix. They stayed unchanged after
the fixes. The independent read-only review found the collection and conversion
escapes, which were verified and fixed with public regressions. No additional
existing behavior test failed.

Two preliminary gate runs overlapped the writing of new red regression tests
and therefore failed those new tests only. Their logs are retained as diagnostic
runs; the accepted run started after the final implementation and tests were
finished. Every gate below is green on that final code, with `CLAUDECODE` unset:

| Gate | Accepted slice 1 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 810 pass, 0 fail | 108.67 s |
| PRs/Backlog/Pantry/Workers tests | 2,120 pass, 4 existing skips, 0 fail | 87.17 s |
| `check-station-rules` | Pass | 6.25 s |
| `check-types:examples` | Pass | 11.92 s |
| `check-deps` (including runtime ownership) | Pass | 2.90 s |

Focused tracer/search/view tests: 47 pass, 147 assertions, 0 fail (0.128 s).
The full PR property suite passed without changing any 15 s gate. Full-model
native/traced parity passed as part of the first gate.
Accepted logs: `/tmp/tend-traced-resume-slice1-accepted-{0,1,2,3,4}.log`.

Commit: the slice-1 `refactor(rules-engine): trace runtime reads and search opening moves`
commit, with the required co-author trailer. Its hash is recorded in the next
slice's entry. No complete files deleted. The final changed paths are the
slice-1 paths listed above, plus `prs/view.test.ts` and this appended report.
No push, installation, external mutation or installed-app access occurred.
The plan remains unchanged. Slices 2–5 may now proceed.


## Slice 2 — implemented, stopped at an existing behavior-test failure

Current status: slice 1 is committed as `de85f250d`; slice 2 is uncommitted.
Slices 3–5 have not started. This entry supersedes the earlier not-started
slice-2 entry. No additional station behavior expectations have been edited.

### Implementation and decisions

The PR fidelity tests now union runtime traced paths over the same model samples
instead of loading `READS`. Their expected pins and 15 s timeouts are unchanged.
`prs-soundness.test.ts` now changes every unrecorded fact leaf and checks that
each sampled rule's result stays the same. It retains the old sampling strides
(37 for mine, 7 for theirs), covers every lane, changes existing unread array
entries and array structure, and counts actual changed leaves. It also varies
an unrecorded input. The full-model native/traced parity test remains.

Removed all four generated station `rules.reads.ts` files, `withReads` and its
module/tests, the generated-file checker, reading query, and `reads`/`write`/
`reading` CLI and tests. The root package script for that removed CLI is gone.
`ReadValue` now lives in `trace.ts`.

The former 433-line static analyzer is replaced by the 297-line `lint.ts`.
Dotted read-path extraction and closure-root analysis are gone. Boolean subject
taint remains only to preserve the unknown-helper purity refusal. Factory/import
resolution, clock/random/env detection, deeply immutable module-binding checks,
rule shape, row shape, and every station decision pattern remain. The inline
block-IIFE gap is closed without refusing branching named helpers.

The former duplicate-name guard checked only generated READS-map collisions:
it rejected equal names with different static read-path arrays. It guarded no
separate runtime contract, so it retires with generation. Checks are traced by
position in their actual lane/table; no replacement name-indexed read map exists.

### Tests changed and review

The new purity and IIFE regressions were written first. IIFE failed as expected.
The purity test's first 30 s run completed its comparisons but timed out at
41.82 s. The success path was changed to avoid formatting a state for every
assertion and serializing every changed subject twice. Its new-test deadline is
120 s, matching full-model parity; samples and result comparisons were retained.
The existing PR property's 15 s gates were not changed. A required change counter
was added following review so a cloned object alone cannot satisfy coverage.
These are changes to a newly written verification test, not accommodations to
an existing station behavior assertion.

Tests solely for retired static paths or CLI generation were deleted. Existing
purity tests embedded in those files were retained as `lintStationRules` tests:
unknown object/array/function/union helpers versus primitives, wrapped subjects,
receivers, clock aliases, nonliteral names, unresolved factories, missing entry
sources, imported rule lint, immutable state and module mutation. The authoring
recipe now verifies lint acceptance; its obsolete generated-path assertions
were removed. Checker fixtures no longer synthesize a READS file. The loader
fixture uses an ordinary `facts.ts` source in place of a generated reads file,
and verifies that it is an ordinary entry. The retained lint outcome assertions
passed. These migrations were part of retiring generation, before the full gates.

Independent read-only review identified missing migrated lint coverage and the
cloned-object counter; both were corrected. It also confirmed the IIFE/helper
shape distinction and the purpose of the retired duplicate-name guard. Final
slice-2 review was interrupted when the required behavior checkpoint occurred.

### Gates and required stop

All commands ran with `CLAUDECODE` unset. No gate was skipped or treated as green
following a failure.

| Gate | Slice 2 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 743 pass, **1 fail** | 124.95 s |
| PRs/Backlog/Pantry/Workers tests | 2,117 pass, 4 existing skips, 0 fail | 79.59 s |
| `check-station-rules` | Pass | 2.91 s |
| `check-types:examples` | Pass | 9.97 s |
| `check-deps` (including runtime ownership) | Pass | 2.00 s |

In the first gate, full-model tracer parity passed in 58.61 s; unread-leaf purity
passed in 32.89 s. The focused migrated lint/loader tests passed (22 tests,
27 assertions, 1.57 s); checker/review lint tests passed (74 tests, 82 assertions,
6.50 s). The full PR property suite passed. Its large comparisons took 8.49,
9.57 and 7.27 s; traced fidelity took 3.86 and 0.78 s.

The failing existing test is:
`examples/stations/brian/lib/workspace-spares.test.ts`,
“managed workspace spare custody > a safely owned invalid-git spare is cleaned
and the same prepare returns a fresh checkout.” It fails at `Bun.spawn` on line
43 with `ENOENT: no such file or directory, posix_spawn 'git'`, during
`retainedHeads()` (line 128, invoked by line 213). Its expected outcome is a
new checkout at the latest head, the upstream file, no retained heads and a
skipped claim outcome. No contrary rule decision or checkout value was observed:
the subprocess launch failed before the retained-head assertion completed.

The same test passed in the concurrently run station gate (0.491 s). That is
useful evidence but does not establish the failure's cause or turn the first
gate green. The workspace test and its production modules are unchanged.
No retry, workaround, test edit or later slice was performed after noticing
this existing behavior-test failure. Brian explicitly required stopping and
reporting any other behavior-test failure, so slice 2 was not committed.

Logs: `/tmp/tend-traced-slice2-{0,1,2,3,4}.log`,
`/tmp/tend-traced-slice2-{red,focused,lint-tests,migrated-tests,purity,properties}.log`.

### Changed paths and deletion counts

Implementation/test changes span `lib/rules-engine/{index,trace}.ts`, removal
of `lib/rules-engine/reads{,.test}.ts`, all four station `rules.reads.ts` files,
`prs/properties.test.ts`, `package.json`, `tooling/check-station-rules{,.test}.ts`,
and the station-rules tooling named above. This report is appended separately.
The final slice-2 code/test diff is 473 added lines and 1,786 deleted lines;
15 complete files were deleted, totaling 1,614 lines. The largest new production
module is `tooling/station-rules/lint.ts` (297 lines); the definition resolver
was trimmed from 308 to 298 lines. No production press-skip or obligation source
change was started.

### Resume point and open question

Resolve the failed Git subprocess launch in the existing workspace-spares
behavior test under Brian's checkpoint ruling, then rerun the failed gate on
unchanged assertions. Finish independent slice-2 review, append accepted gate
results and commit slice 2 only after every gate is green. Continue slices 3–5
in order. No press-skip or owes/unification decisions have been implemented.

The plan SHA-256 is still
`7a51f177723307909b0fae629628cbff4e122c6f2d3082dd9bfab21c09386b16`.
No push, dependency installation, external mutation or access to
`~/.config/tend/` occurred.

## Resume — slice 2 accepted with sequential gates (2026-10-10)

Brian's reviewer found the isolated workspace-spares suite green and authorized
resuming with every gate sequential. The unchanged isolated suite passed here:
32 pass, 0 fail, 127 assertions, 14.37 s. All gates in this resume ran strictly
one at a time, with `CLAUDECODE` unset. Independent read-only slice-2 review was
completed without running gates and found no blocking issue.

| Gate | Accepted slice 2 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 744 pass, 0 fail | 123.71 s |
| PRs/Backlog/Pantry/Workers tests | 2,117 pass, 4 existing skips, 0 fail | 78.18 s |
| `check-station-rules` | Pass | 2.44 s |
| `check-types:examples` | Pass | 9.07 s |
| `check-deps` (including runtime ownership) | Pass | 1.33 s |

The first sequential station gate had the same invalid-git spare ENOENT
(2,116 pass, 4 skips, 1 fail; 78.90 s). An unchanged sequential retry passed.
Thus overlapping gates are not sufficient to explain this transient failure.
Read-only diagnosis found a pre-existing test-observer race: `prepare()` starts
background replenishment before returning (`managed-workspaces.ts:193`);
`cloneInto()` creates a `.tmp` directory before cloning its checkout
(`workspace-checkout.ts:52`); replenishment later renames it into the standing
spare (`workspace-spares.ts:122`). `retainedHeads()` scans every `.tmp` without
awaiting the owner's background work (`workspace-spares.test.ts:128,213`).
It can attempt to spawn Git with an absent or renamed cwd. All affected workspace
sources and assertions are unchanged. The checkout-created/latest-head/upstream
assertions had passed before that launch failed. No rule behavior mismatch was
observed; no test, timeout, production workaround or gate scope was changed.
The nondeterministic observer remains an open issue outside this plan's paths.

Full-model native/traced parity passed in 59.91 s and unread-leaf purity in
33.07 s. PR properties passed with every existing 15 s gate unchanged; traced
fidelity took 4.13 and 0.79 s. No implementation or test changes were made during
this resume. Slice-2 changed paths and deletion counts remain those above.

Logs: `/tmp/tend-traced-slice2-sequential-workspace.log`,
`/tmp/tend-traced-slice2-sequential-{0,1,1-retry,2,3,4}.log`.
Commit: `refactor(rules-engine): retire generated reads and retain purity lint`,
with the required co-author trailer; hash recorded in the following slice.
The fixed plan hash remains `7a51f177723307909b0fae629628cbff4e122c6f2d3082dd9bfab21c09386b16`.
Slices 3–5 can proceed. No push, install, external mutation or installed-app
access occurred.

## Slice 3 — declared press skips (2026-10-10)

Slice 2 is committed as `c1dbb4515`. Slice 3's commit is
`refactor(rules-engine): declare press skips and trace their evidence`, with the
required co-author trailer; its hash is recorded in the following slice.

Rules carry a required generic `skip` property, null for ordinary checks and
`{ reason, when }` for a declared skip. The engine knows neither memory nor
presses: snapshot evaluation applies the declared predicate and reports
`skipped: "press"` only when it skips. The lane layer owns `pressSkip` and
`skipOnPress`. Switch, given-up, handled, ADR and foreign-claim predicates no
longer contain a press bypass. Store refusals, candidates and PR policy checks
already use snapshot evaluation, so they share this one application point.
Backlog's `specNotOwed` declares the same skip through its subject adapter;
its effect-time pressed facts remain unchanged.

`traceRule` records the skip predicate, then the underlying predicate only if
needed. Explanations and fidelity use this effective rule evidence. Full-model
parity and unread-leaf purity compare effective native evaluation with tracing,
retaining their states, strides, coverage assertions and deadlines. Unpressed
explain evidence and existing decision/refusal assertions remain unchanged.

Press-meaning decisions: `isUnreviewedAtHead` retains the press as an explicit
request for another review, coordinated with the manual-review obligation.
`isHandedOverOrPressed` retains the alternative admission of an explicit request
without an existing worker. Neither is merely a restriction being bypassed.
Manual review identities and Backlog manual restart also retain their press
meaning. ADR board eligibility now asks the same declared check through the
engine, so its pressed behavior is preserved without copying the bypass.

The checker needed static resolution for a known rule array evaluated from a
board rule. This is limited to the real engine declarations and inspects held
predicates, skip predicates, the callee and every argument. Unknown arrays and
possible predicate overrides remain refused. Object members respect later
spread precedence, including union/intersection types, literal computed keys
and conservative refusal of unknown computed keys. Skip shape/purity lint
inspects resolved rule/suspension objects, including shorthand skips; unrelated
station data named `skip` remains accepted.

Tests were written first. The initial press test failed on missing public
exports. Checker regressions failed for impure/mutable/block skips, unresolved
overrides and the new evaluator seam before implementation. Independent review
found skipped first-argument/callee analysis, unknown spread variants and
shorthand skip coverage; each received a red regression and a fix. One new
accepted fixture was made explicitly immutable with `as const`, preserving the
existing module-state rule. A new-test syntax error and a missing SourceFile
parent guard were corrected; no existing expected outcome was changed. Focused
press/ledger/policy tests passed (30 tests); final lint/review tests passed
(67 tests). The independent review found no further runtime/press issue.

| Gate | Accepted slice 3 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 766 pass, 0 fail | 139.33 s |
| PRs/Backlog/Pantry/Workers tests | 2,122 pass, 4 existing skips, 0 fail | 78.08 s |
| `check-station-rules` | Pass | 2.74 s |
| `check-types:examples` | Pass | 9.04 s |
| `check-deps` (including runtime ownership) | Pass | 1.21 s |

Every gate ran sequentially with `CLAUDECODE` unset. Effective full-model parity
took 76.73 s; unread-leaf purity took 32.75 s. PR fidelity took 3.98 and 0.80 s,
and every existing 15 s property gate passed. No genuine station behavior test
failed. An earlier full library gate also passed, before final review fixes;
the accepted full gate was rerun after those fixes.

Changed paths: `lib/lanes/lane.ts` and new `press.test.ts`;
`lib/rules-engine/{rules,ledger,trace}.ts`; Backlog `policy.ts`;
PRs `{rules,policy,view}.ts`, `policy.test.ts`, `properties.test.ts`;
`tooling/station-rules/{definitions,lint}.ts`, `lint.test.ts`,
`prs-{trace,soundness}.test.ts`; this appended report.
Implementation/tests: 247 added lines, 42 deleted lines; no complete files
deleted. Lint is 333 lines (297 before this slice); resolver is 313 (298 before).

Accepted logs: `/tmp/tend-traced-slice3-{0,1,2,3,4}-final.log`.
Diagnostic/focused logs use `/tmp/tend-traced-slice3-*` with red, focused, lint
and retry suffixes. The pre-existing workspace observer race remains open;
both final full gates passed its unchanged assertions. Slice 4 may proceed.
The plan remains unchanged; no push, install, external mutation or installed-app
access occurred.

## Slice 4 — implemented, stopped at genuine behavior failures (2026-10-10)

Current status: slice 2 is committed as `c1dbb4515`, slice 3 as `ba739f0e4`.
Slice 4 is uncommitted. Slice 5 has not started. This entry supersedes the old
not-started entries. Brian's explicit rule applies: “stop and report any genuine
behavior-test failure.” No implementation fix, expectation edit, further gate
or later slice was performed after detecting these behavior failures.

### Implementation and decisions

New `stations/prs/obligations.ts` owns readonly `FIX_ROWS` and `REVIEW_ROWS`,
their event identities/reasons, and manual-review obligations. Policy calls the
same exported pure evaluators rather than repeating those definitions. `owesFix`
derives whether fix obligations exist; `isParentNotOwingFix` uses that same
source. `wantsReview` was derived from review obligations with the current
external review timestamp as its cutoff. This latter unification is not accepted:
the failures below show that admission and ledger debt have different contexts.

The change-request representation has no observed native-facts divergence:
`facts.ts:207` derives `hasChangesRequested` directly from
`changeRequestsAtHead.length > 0`. Fix admission now reads the events rather than
that duplicated boolean. The new public regression checks fix admission, parent
waiting, traced event reads and obligation reasons. It failed first because the
old predicate read `gh.hasChangesRequested`; it then passed without edits.

Backlog audit: no separate “owes” predicate duplicates its obligations.
`evaluateWork` consults the spec source/ledger, `START_OWED` consumes that same
spec evaluation, and `factsOf` derives `isSpecced` from it. No Backlog production
change was needed in this slice. Its effect-time press adapter remains intact.

### Gates and required stop

Commands ran strictly sequentially with `CLAUDECODE` unset. Focused policy/view
tests passed: 26 pass, 0 fail, 172 assertions, 0.24 s. The first full gate for
this slice was the station gate; it failed in 74.49 s:
2,119 pass, 4 existing skips, **4 fail**, 9,363 assertions.

| Existing assertion | Contract | Slice-4 result |
|---|---|---|
| `prs/obligations.test.ts:289`, ask B arriving during review A | B remains owed after A posts later, then becomes assigned (`["ask:ask-B"]`) | B remains outstanding but no assignment starts (`[]`) |
| `prs/page.test.ts:306`, unasked PR that gave up | Later, no press, headline `failed 4 times at this head · not asked`, tone `bad` | Later, no press, headline `not asked`, tone `none` |
| `prs/properties.test.ts:135`, fix fidelity | `doesOweFix` pins only `input` | Also pins `gh.head` |
| `prs/properties.test.ts:141`, review fidelity | `isReviewWanted` pins only `input` | Also pins `gh.head` |

The first two are genuine behavioral changes, independently confirmed by
read-only review. After A posts at a time later than B's ask, the new rule uses
the latest `myLastReviewSubmittedAt` and filters B out. Policy correctly keeps
B through the cutoff frozen in the captured assignment. Admission then refuses
“not asked” even while the ledger owes B. In the gave-up case, the view tests a
hypothetical press; the shared manual-review row makes admission pass without
an ask, so the old failed/refused row no longer matches.

The fidelity changes come from computing obligation identities (including
`gh.head`) inside the derived checks. Expectations and all 15 s gates remain
unchanged. The sampled behavioral PR properties and their historical comparison
tests passed; the two fidelity assertions failed. No timeout failed. The second
self-review fidelity assertion was not reached after the fix fidelity failure.

Library/tooling/checker gate, `check-station-rules`, `check-types:examples` and
`check-deps` were **not run for slice 4** after the required stop. Slice 4 has
not passed the commit gates and must not be committed. The workspace-spares
assertions passed in this station run; these failures are unrelated to the
earlier Git launch race.

Logs: `/tmp/tend-traced-slice4-{red,focused,1}.log`.

### Changed paths, tests and resume point

Uncommitted paths: new `examples/stations/brian/stations/prs/obligations.ts`,
`prs/rules.ts`, `prs/policy.ts`, `prs/policy.test.ts`, and this appended report.
Code/tests: 57 added lines, 40 deleted lines; no complete files deleted. The
35-line source replaces definitions removed from policy (148 → 118 lines).
The only new test is the fix/parent trace regression; no existing behavior or
fidelity expectation was changed. No changes were made after the checkpoint
apart from read-only diagnosis and this report.

Open resume questions: preserve the existing review admission restriction
while sharing its authored request source, or explicitly accept different
manual-review admission? How should admission receive the frozen review cutoff
without re-deriving ledger state? Should deriving a check from full obligations
also change the two public fidelity pins to include event-identity reads, or
should checks avoid constructing identities? These need reconciliation with
the fixed plan and unchanged behavior before slice 4 resumes. Slice 5's
simplification/docs work remains pending and was not stacked on this red slice.

The plan hash is still `7a51f177723307909b0fae629628cbff4e122c6f2d3082dd9bfab21c09386b16`.
No push, install, external mutation or access to `~/.config/tend/` occurred.

## Resume — slice 4 accepted (2026-10-10)

Brian supplied Claude's reviewer ruling: review admission and review debt are
different questions. `wantsReview` and `isReviewWanted` now exactly match HEAD;
neither derives admission from manual review obligations or a live cutoff.
`REVIEW_ROWS` remains the single definition of review debt, evaluated against
the cutoff policy freezes in the assignment.

Each fix row now owns an event selector and the conversion from one event to
its obligation id and reason. `owesFix` asks whether any row has events;
`isParentNotOwingFix` uses that predicate. Neither constructs identities or
reads `gh.head`. The existing change-request event regression remains as written.
No tests, expectations, sampling or time limits were edited during this resume.
The four reported failures were reproduced first, then all four passed in the
unchanged focused suite: 127 pass, 0 fail, 402 assertions, 36.36 s.

Independent read-only review confirmed the admission/debt split, all six fix
identity formats and reasons, review debt and frozen cutoff capture. Missing
promotion occurrences still throw during debt conversion while admission tests
only the promotion event. One malformed synthetic edge differs: an orphan
`promoteOccurrence` with `promoteFrom: null` now emits no promotion debt.
Native facts, the store and both models always set and clear those fields
together; no supported producer of that invalid pair was found.
Backlog's prior audit stands: its owed work already derives from the source and
ledger, with no separate duplicated owes predicate to remove.

Every gate ran sequentially with `CLAUDECODE` unset:

| Gate | Accepted slice 4 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 766 pass, 0 fail | 136.00 s |
| PRs/Backlog/Pantry/Workers tests | 2,123 pass, 4 existing skips, 0 fail | 80.57 s |
| `check-station-rules` | Pass | 2.71 s |
| `check-types:examples` | Pass | 9.12 s |
| `check-deps` (including runtime ownership) | Pass | 1.31 s |

The PR property suite's fidelity assertions at lines 135 and 141 and all
existing 15 s gates passed unchanged. The pre-existing workspace observer race
did not fail either full gate. No retry or workaround was needed.

Changed code/test paths: `stations/prs/{obligations,rules,policy}.ts` and
`policy.test.ts`; this report is appended separately. Relative to slice 3:
61 added lines, 39 deleted lines, no complete files deleted. The new obligations
module is 40 lines; policy is 148 → 118 lines. Commit:
`refactor(prs): derive fix admission from obligation events`, with the required
co-author trailer; hash recorded in the closing entry.

Logs: `/tmp/tend-traced-slice4-resume-{red,focused}.log` and
`/tmp/tend-traced-slice4-sequential-{0,1,2,3,4}.log`.
Slice 5 may proceed. The plan is unchanged. No push, install, external mutation
or installed-app access occurred.


## Slice 5 — simplified and documented (2026-10-10)

Commit: `bf53da6c1` — `refactor(rules-engine): simplify traced rules and document authoring`.
Slice 4 is committed as `9e51d26fb`. Both have the required co-author trailer.

Fix and review debt evaluators now capture their rows once. The fix policy
uses its evaluator directly, removing a forwarding closure and repeated
constructor setup. The review adapter still supplies the ledger's frozen
cutoff. Six unconsumed exports are private: `MOVES`, `isAdrCleared`,
`NUDGE_AFTER_MS`, `Traced`, `Narrowed` and `refusals`. The purity lint's internal
analysis wrapper is merged into its public entry point with the same finding
order and deduplication key. The tracer checks a callable member's ownership
once before recording and wrapping it.

The closing export sweep retains the public engine contracts `diff`, `decide`
and `statesOf`, and the predicate `isHandledAtHead` used by the historical PR
property comparison. No test was rewritten to reach a different interface.
The ambient-IO sweep found no clock, random, environment or cwd reads in the
engine or authored PR/Backlog policy predicates. Tooling source loading remains
in its existing filesystem adapters. No further generated-read machinery or
unused helper requiring deletion was found in scope.

Updated `examples/stations/brian/lib/rules-engine/README.md` and
`docs/agents/station-rules.md`: plain pure predicates, reasons, wait/refuse,
declared press skips, event-derived fix admission, separate review admission
and cutoff debt, traced explain evidence and bounded unpruned search. Removed
obsolete generation/CLI/pruning instructions and corrected the manual-review
owner and provider-wall recipe. Existing documentation assertions and the
executable TypeScript example remain unchanged and pass.

### Review, correction and gates

Initial focused cleanup tests passed: 117 tests, 310 assertions, 0 failures,
4.28 s. Engine/documentation tests passed: 51 tests, 241 assertions, 0 failures,
0.734 s. Independent read-only review confirmed debt/cutoff preservation,
purity-lint equivalence and documentation accuracy.

The first full library gate failed only at module loading: the cleanup had
removed `statesOf`, which `lib/lanes/check.test.ts:3,31,63` imports directly.
Result: 761 pass, 1 fail, 1 error, 143.87 s. The independent export audit had
missed that consumer; its conclusion was corrected. Restored the export and
re-audited the other six removals with narrow searches including tests. The
unchanged lane property tests passed: 5 tests, 9 assertions, 0 failures,
0.183 s. No behavioral assertion mismatch was observed, and no test file,
expectation, sample or timeout was edited. The entire library gate was rerun
before starting any later gate.

Every accepted gate ran sequentially with `CLAUDECODE` unset:

| Gate | Accepted slice 5 result | Elapsed |
|---|---|---:|
| Library/tooling/checker tests | 766 pass, 0 fail | 141.06 s |
| PRs/Backlog/Pantry/Workers tests | 2,123 pass, 4 existing skips, 0 fail | 79.90 s |
| `check-station-rules` | Pass | 2.73 s |
| `check-types:examples` | Pass | 9.17 s |
| `check-deps` (including runtime ownership) | Pass | 1.27 s |

Full-model native/traced parity took 77.86 s; unread-leaf purity took 33.14 s.
The final PR fidelity comparisons took 4.15 and 0.83 s. All original PR property
assertions and 15 s gates passed, including the four assertions from the
slice-4 stop. The workspace observer race did not occur in either accepted
full gate.

Changed code paths: `lib/rules-engine/{rules,table,trace}.ts`,
`stations/prs/{obligations,policy,rules}.ts`, `tooling/station-rules/lint.ts`;
plus the two authoring documents. Code: 16 added, 18 deleted lines. Documents:
101 added, 72 deleted lines. Total slice 5: 117 added, 90 deleted lines across
9 paths; no complete files deleted. Lint is 333 → 329 lines; trace is 189 → 191.
No test files changed in this slice.

Logs: `/tmp/tend-traced-slice5-{focused,docs-focused,export-focused}.log`,
`/tmp/tend-traced-slice5-sequential-0.log` (rejected import failure),
`/tmp/tend-traced-slice5-sequential-0-retry.log`, and
`/tmp/tend-traced-slice5-sequential-{1,2,3,4}.log`.

## Final summary of the whole change

All five slices are complete. This entry supersedes every earlier stop or
not-started status. The commits are:

| Slice | Commit | Result |
|---|---|---|
| 1 | `de85f250d` | Runtime tracer, traced explain and bounded unpruned opening search |
| 2 | `c1dbb4515` | Generated reads and CLI retired; purity/shape lint retained |
| 3 | `ba739f0e4` | Press skips declared once and applied by snapshot evaluation |
| 4 | `9e51d26fb` | Fix admission and parent waits use obligation events; review admission preserved |
| 5 | `bf53da6c1` | Remaining setup/exports simplified and authoring documentation updated |

The final layout keeps workflow meaning in authored station code. The generic
engine owns snapshots, ledgers, tracing and bounded search. The lane layer owns
the meaning of a press. PRs' `obligations.ts` owns fix event selection and debt
conversion plus review debt; `policy.ts` owns cutoff capture and ledger context.
Backlog already consumes source/ledger evaluations for its owed work. Tooling
checks shape and purity without extracting or generating runtime read paths.

Across the whole change from `25926f52b`, code/tests/documents span 49 paths:
1,367 added lines, 1,988 deleted lines, net 621 fewer lines. Fifteen complete
files were deleted, totaling 1,614 lines: four generated station read files,
the engine reads module/tests and the generator/query/CLI machinery and tests.
This appended report is excluded from those counts. Largest affected production
files: PR view 508 → 507 lines; policy 151 → 118; the old 433-line read analyzer
is replaced by 329-line lint; definition resolution 308 → 313. New tracer:
191 lines. New PR obligation module: 40. Opening search: 53 → 56.

The accepted explain contract changes were the two reviewer-authorized
facts-rooted evidence assertions in slice 1. List evidence remains a list with
its length. Generated-path and CLI tests retired with their machinery; retained
purity assertions migrated to lint tests. Newly written regressions and their
review corrections are recorded in the slice entries. No existing station
behavior or PR fidelity expectation was edited to accept the rejected slice-4
changes, and every test stayed unedited during slices 4's resume and 5.

Decisions are settled: press-skipping restrictions are declared once; presses
that request work retain their meaning in predicates. Fix admission reads
native events without debt identities. Review admission stays as on HEAD and
review debt uses the frozen cutoff. Backlog's effect-time press accounting is
preserved. Opening search is bounded and unpruned by read relevance, including
moves with preconditions and repeated state-changing moves.

No plan decision remains open. Follow-ups/limits: the pre-existing workspace
observer race remains outside this plan's paths; orphan promotion occurrences
are malformed synthetic facts that supported producers do not create; the
tracer remains an authoring diagnostic rather than a sandbox for arbitrary
closures or custom objects with private/internal slots. No installed-app or
external-service verification was performed; the real station integration,
model, purity and boundary gates above are the verification evidence.

The fixed plan remains byte-identical, SHA-256
`7a51f177723307909b0fae629628cbff4e122c6f2d3082dd9bfab21c09386b16`.
No push, dependency installation, external mutation or access to
`~/.config/tend/` occurred. The final report is committed separately after
slice 5 so both slice commit hashes are recorded accurately.

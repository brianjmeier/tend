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

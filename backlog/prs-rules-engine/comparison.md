# RE-01: the four engine variants compared

2026-10-02. Four agents built the fix lane on obligations from one brief and
one scorecard. The details are in `variant-a.md` … `variant-d.md` on each
branch. Every figure below was re-run in a fresh checkout of each branch.

## Where all four landed

All four ended up with the same core, whichever library they started from: a
plain-TypeScript **obligations table**. Each kind of owed work is declared
once with the lane that owes it and an id GitHub gives it. A worker's report
discharges ids. A lane starts when an id it owns is still owed and nothing
holds the PR. Every library route either reproduced that table exactly or
could not ship.

## Results

| | A: vanilla | B: libraries | C: Prolog / statecharts | D: Effect |
|---|---|---|---|---|
| Branch | `brian/re-01-obligations-vanilla` | `brian/re-01-engine-libs` | `brian/re-01-engine-states` | `brian/re-01-engine-effect` |
| `test:examples` | 3316 pass | 3316 pass | 3319 pass | 3318 pass, **2 fail** |
| `check-types:examples` | clean | clean | clean | clean |
| `check-deps` | ok | ok | ok | **fails**: Effect outside the daemon |
| RE-01 checker, fix lane | 0 stalls, 0 repeats | 0 / 0 | 0 / 0 | 0 / 0 |
| Its own scenarios | pass | pass | pass | pass |
| C's scenarios run on it | 6/10 | 5/10 | 10/10 | 7/10 |
| **Two words at one head** (red CI answered, then a change request answered, then red again at the same head) | **woken twice for one red CI** | **woken twice** | once | once |
| Sequence check across ticks | none | none | BFS walk, 10 events deep, ~1.2 s | none |
| Dependency in the tick | none | none (libs in scratch only) | none (Prolog in scratch only) | `effect` (blocked) |
| Tick, 200 PRs | 0.034 ms | 0.07 ms | 0.24 ms | 0.19 ms |

C's scenario file uses C's fake GitHub, so some of A/B/D's misses there
(threads, queue drops, migration) may be differences between the fakes. The
two-words case uses only CI and change-request facts, which all fakes model
the same way, and on A and B it is a real bug. Both overwrite `discharged`
with the last report's ids; C and D add to it. Only C's sequence walk could
find this: the 781k-state snapshot checker and every scenario suite passed.

## What each family taught

- **Rule-engine libraries (B).** json-logic-engine, GoRules ZEN and
  json-rules-engine all matched the table across 781k plus 2.26M states.
  None earns its place:
  - only json-logic-engine is synchronous;
  - they are 7× to 500× slower;
  - a typo in the JSON is silently null, beyond `tsc`;
  - of four mutations, a comparison would catch two.
  - ZEN's decision trace is the best explanation format of any of them. That
    matters only if a rules editor is ever wanted.
- **Prolog / statecharts (C).**
  - Only swipl-wasm fits a synchronous tick: tau-prolog uses `setTimeout`
    and reads the clock, and Trealla is promise-only. swipl-wasm is 13 MB.
  - A 78-line `fix-lane.pl` decides all 718,272 model subjects exactly as
    the table does, and `ticks.test.ts` passes with it swapped in.
  - It adds two things the table lacks: explanations derived from the
    rules, and "what would have to change for the fixer to start" queries.
  - It costs a second language to keep faithful (a 31 s drift suite) and is
    about 35× slower per tick.
  - XState: `@xstate/graph` has no depth bound and needs a synchronous step.
    A 30-line breadth-first walk over the station's own code did the job
    better.
- **Effect (D).** Effect cannot enter station code today: `check-deps`
  refuses it, the station transfer becomes ambiguous so the station cannot
  install, and it pushed the view bundle past the socket cap. The agent's
  own verdict: exhaustiveness already comes from a `Record` over a union, a
  typed decode is about 15 plain lines, and `TestClock` does not explore
  interleavings. It earns nothing worth moving the line for.

## Recommendation

Build on **C's branch**: the plain table, plus the two lifecycle rules only
it gets right:

- a worker's report discharges what it was briefed on at start;
- reports at one head add up.

Change two things:

- take **B's GitHub-native ids** (review id, thread + latest comment id,
  queue event id) wherever C still uses times;
- keep **C's sequence walk as a gate** beside the snapshot checker, because
  it is the only check that has found a bug the others missed.

Use no library and no Effect in the tick. Prolog fits as an offline
"why / what-if" explainer if one is wanted, not in the tick.

## Decisions for Brian

All four variants made the same two behaviour changes:

1. **"Fix ready" when new work arrives.** All four now wake the fixer. Before,
   it waited for Push.
   - (a) Keep waking it.
   - (b) Hold until Push.
   - (c) Hold, and have the row say what arrived.
2. **Self-review.** Its word no longer counts as the fix lane's. Ratify, or
   restore.

Open on every variant:

3. **What identifies red CI.**
   - (a) The head commit: a re-run that goes red again at the same head is
     not new work.
   - (b) The check suite's run id, which needs one more field in the query.
4. **A press with nothing owed.**
   - (a) Refused, as today.
   - (b) A press is its own obligation and starts the lane.
5. **Migrated `prs.json`.**
   - (a) PRs keep today's stalls until their head moves.
   - (b) Settle the current obligations on the first read (D).
6. **Pruning `discharged`.**
   - (a) Never.
   - (b) On a head change.
   - (c) To the ids GitHub still shows.
7. **Prolog's place.**
   - (a) None.
   - (b) An offline explainer.
   - (c) In the tick: swipl-wasm, 13 MB, plus a drift suite.
8. **Next slice.**
   - (a) The review lane: R1 becomes a re-review ask id.
   - (b) The row says what is owed, generated from the ids.
   - (c) Port to the setup copy. This replaces its `hasNewChangeRequest`.

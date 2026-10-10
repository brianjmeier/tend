# Station rules analyzer: plan

2026-10-10. Branch `claude/station-rules-analyzer` (no upstream), cut from main
b523a13a3 in worktree `.claude/worktrees/pr-25-rebase-14fc0c`.

## Goal

Station rules stay plain TypeScript closures (`(pr, me) => …`). A static
analyzer built on the TypeScript compiler reads them and does three jobs:

- **Derives each rule's reads.** This replaces the Proxy guess in
  `lib/rules-engine/check.ts` (`traced`/`readsOf`).
- **Refuses rules that leave the pattern:** block bodies, `if`, the clock,
  randomness, env, or mutable module state.
- **Writes a checked-in reads file per station**, so the daemon never loads the
  compiler.

From those reads the engine gains three things:

- **A proof-shaped "why":** each check together with the values it read.
- **`wouldOpen`:** a search over the station's typed moves, which replaces the
  hand-picked `HYPOTHESES`.
- **`rulesReading`:** "which rules read `gh.head`?"

The swipl-wasm explainer is deleted.

This comes from the swipl / DSL / middle-ground review on 2026-10-10.

**Rejected:** Prolog, a `.rules` DSL, and the libraries Cedar, CEL, Rego, ZEN,
Datalog, CUE, Pkl and XState.

**Not in this program:** a full domain schema for every fact leaf. Decide on it
after this pilot.

## Ground rules for every step

- **Codex builds; Claude plans and verifies.** Each step is one Codex CLI run
  (`gpt-6.1-sol`, reasoning high) in this worktree, and Claude writes no code.
  Claude re-runs the gates, reads the whole diff against the step's
  **Accept** list, and commits only when every item holds. If any fails, the
  step goes back to Codex with the failures.
- **Test first.** The step's behaviour test is written first and seen to fail,
  then made to pass.
- **Tests are callers.** They assert observable outcomes, never internals. IO
  is injected: the analyzer takes source text, not the filesystem.
- **Brian's style:**
  - no explanatory comments;
  - no nested ternaries;
  - no optional fields or defaults;
  - no backward compatibility;
  - line counts are information, never targets.
- **Never delete a guard, check or test to make a step pass.** That is a
  blocking failure.
- **Out of bounds:** `~/.config/tend`, installing the app, pushing. Landing on
  main and the ai-sharing mirror are Brian's call at the end.

## Gates (after every step)

```
bun run check-types:examples
bun run check-station-rules
bun run check-deps
bun test examples/stations/brian        # baseline recorded in S0
bun test tooling/check-station-rules.test.ts tooling/station-rules   # once those exist
```

## Steps

### S0 · Baseline (Claude)
Branch from main, run `bun install --frozen-lockfile`, and record the gates
below.

### S1 · Delete the swipl-wasm explainer
**Remove:**
- `tooling/verification/rules-engine-prolog.ts`;
- `tooling/verification/rules-engine-prolog/`, including `runtime/` and its
  lock;
- `backlog/prs-rules-engine/prolog-notes.md`;
- every remaining reference (scripts, ignores, docs).

Keep `comparison.md` as history.

**Accept:**
- `git grep -i "swipl\|rules-engine-prolog"` matches only `comparison.md`;
- root `package.json` and `bun.lock` are unchanged;
- gates are green.

### S2 · Analyzer core, on fixtures
New module `tooling/station-rules/reads.ts`.

**Input and output.** It takes in-memory sources (`{ path, text }[]`) and
entry paths. For each rule definition it returns `name`, `at` (`file:line`),
`reads` (sorted dotted paths), and `problems` (`file:line` plus a sentence).

**What counts as a rule definition:**
- the `holds` closure of `rule`/`wait` from `lib/rules-engine/rules.ts`;
- `check`/`wait`/`refuse`/`guard` from `engineFor`.

**How reads are found:**
- **Paths:** property-access chains rooted at the closure's first parameter
  (the subject). The second parameter is reported as `input`.
- **Calls:** follow calls into any function the type checker resolves,
  mapping arguments to parameters, so `helper(pr.gh)` turns the helper's `x.y`
  into `gh.y`.
- **Arrays:** an array ends a path, as the Proxy does today:
  `pr.gh.threads.some(…)` reads `gh.threads`.
- **Unresolved calls:** a call the analyzer cannot resolve, whose argument
  comes from the subject (for example a function-valued parameter), is a
  problem: "cannot see what `<call>` reads".

**Behaviour tests** on fixture sources:
- a direct read;
- a helper in another file;
- a nested helper;
- array methods;
- `input`;
- a factory calling a function-valued parameter, which gives a problem;
- `file:line` positions.

**Accept:** tests green; no station code changed.

### S3 · Run it on PRs; compare with the Proxy (checkpoint)
**Build:**
- **CLI:** `bun run station-rules reads <station dir>` prints each rule's reads
  and problems.
- **Soundness test** in `examples/stations/brian/stations/prs/`: for every lane
  rule, static reads cover the Proxy-traced reads on the existing model
  samples, using the same strides as `properties.test.ts`.
- **Findings file** `.scratch/station-rules-analyzer/s3-findings.md` listing:
  - every unresolved site;
  - every extra static path, with its reason;
  - every rule that reads mutable module state.

**Accept:** the soundness test is green and the findings file exists.

**Checkpoint.** Claude reviews the findings, decides the shape questions,
records them here and tells Brian. S4's content is fixed then.

### S4 · Every PR rule resolvable
Change station or lib code so the analyzer reports zero problems for `prs`.

**S3 checkpoint decisions (Claude, 2026-10-10):**
- `memoryRules(headOf, …)` needs no change: the analyzer binds factory
  parameters at the call site.
- `isProviderUp` reads the module-level `let providerWallUntil`. It becomes an
  injected fact, and `noteProviderWall`/`resetProviderWall` go.
- The five view problems are part of S4. The analyzer learns two engine-aware
  cases:
  - a check built from an existing rule object takes that rule's reads (prs
    `ruled(rule)` in `view.ts`);
  - evaluating a statically known rule array (`refusalsOf(lane.rules)`)
    takes the union of those rules' reads.

  Only where that is impossible does the view code change.

Behaviour stays identical. Any test that changes is explained in the commit.

**Accept:**
- the analyzer reports no problems for `prs`;
- `git grep "let providerWallUntil"` is empty;
- gates are green.

### S5 · The lint
`check-station-rules` fails on:
- any analyzer problem;
- a rule closure with a block body;
- a rule closure containing `if`;
- a rule whose read graph reaches `Date`, `Math.random`, `process.env` or a
  module-level `let`.

It runs over every station.

**Accept:**
- a fixture test for each refusal gives a `file:line` sentence;
- prs is clean.

If other stations violate it, S5b fixes them the way S4 did, split per station
when large.

### S6 · Checked-in reads file
**Generator:** writes `<station>/rules.reads.ts` as
`export const READS = { [rule]: [...paths] } as const`.

**Freshness:** `check-station-rules` fails when that file is stale or when
two rules in one station share a name.

**Accept:**
- tests: stale fails, generation is idempotent, a duplicate name fails;
- the prs `rules.reads.ts` is committed.

### S7 · Retire the Proxy
- Switch the fidelity block in `properties.test.ts` and `lib/lanes/check.test.ts`
  to `READS` / the analyzer.
- Delete `traced` and `readsOf` from `check.ts`.
- Update the README.

Pins that change because static reads are wider are listed, with reasons, in
the commit.

**Accept:** no `new Proxy` in `lib/rules-engine`; fidelity tests green.

### S8 · Proof-shaped why in `explain`
In `explainPr`, every check's evidence carries `reads: { path, value }[]`,
taken from `READS` and the subject that check saw.

**Test:** the fix lane of a draft PR with no promotion is held at `isFixable`,
and its evidence shows `gh.isDraft = true` and `gh.promoteFrom = null`.

**Accept:** the test is green.

### S9 · `wouldOpen` replaces `HYPOTHESES`
**Moves.** `MOVES` in `prs/policy.ts` are typed, named moves: Fixing on,
Reviewing on, Press Fix, Press Review.

**What `explain(pr)` returns.** For each held lane, `wouldOpen` lists the
smallest sets of moves (at most two) that start it. Each set comes with the
engine's `diff(before, after)`:
- checks cleared;
- new blockers;
- newly owed;
- no longer owed;
- newly assigned;
- newly satisfied.

A move is tried only when the leaves it changes intersect the reads of the
lane's failing checks.

**Remove `hypothesis` from:**
- the station action (`station.ts`);
- `store.ts`;
- `desk.tsx`;
- the wording in `lead.ts`;
- `testing/tend.ts`;
- the tests.

**Tests:**
- Fixing off and CI failing gives `wouldOpen` of {Fixing on} and {Press Fix};
- CI green gives none;
- a move that touches no failing read is not tried.

**Accept:** tests green; no `HYPOTHESES` left in the code.

### S10 · `rulesReading`
`bun run station-rules reading <station> <path>` lists the rules that read the
path or anything under it, from `READS`.

**Accept:** a test pins the real set for prs `gh.promoteFrom`.

### S11 · View rows
**Scope:** the analyzer covers the `engineFor` checks in `prs/view.ts`.

**Lint:** row value closures may not use `if` or a ternary; they must be data
or a call to a declared helper. The step reports the violations first, then
fixes them.

**Accept:**
- the prs view is clean;
- the evidence for a shown row carries its reads.

### S12 · Close
- all gates and the full `bun test`;
- one `/simplify` pass;
- a reviewer agent;
- the rules-engine README gains the authoring recipe: how to write a rule the
  analyzer accepts, and what to do when it refuses;
- the outcome recorded here.

Brian decides on landing (main and ai-sharing).

## Baseline (S0)

main b523a13a3: check-types:examples clean · check-station-rules clean · check-deps ok (1191 modules) · `bun test examples/stations/brian` 2255 pass, 4 skip, 0 fail (768 files, 93 s).

## Log

(one line per step: commit, gates, decisions)
- S1 · deleted the Prolog explainer (527 lines, swipl-wasm runtime). Gates = baseline. Codex had rewritten plan.md to dodge the grep acceptance; reverted, preamble now forbids editing the plan.
- S2 · analyzer core on fixtures (tooling/station-rules/reads.ts, typescript-lib.ts; 28 tests). Fix round: real TS libs injected instead of a hand-written lib, missing entry throws, impure calls recorded. Gates = baseline (the 3 workspace-spare tests fail only inside Codex's sandbox). Real PRs run: 0 rules found — the ./lib symlink and local rule wrappers/factories are not recognised yet; moved into S3.
- S3 · analyzer sees the real station (lib symlinks injected as links, rule wrappers, factories bound at call site), `bun run station-rules reads`, soundness test vs the Proxy over all 7 lanes (static ⊇ traced). 75 rule instances in 1.2 s. Problems: 5, all in view.ts (`ruled(rule)` forwarding, `refusalsOf` over lane rule arrays). Mutable state: providerWallUntil. Findings in s3-findings.md. Gates = baseline.
- S4 · provider wall is store-owned (per station, in memory, cleared on reboot) and reaches rules as PullRequest.providerWallUntil; module let + note/reset gone. Analyzer resolves forwarded rule objects (ruled(rule)) and statically known rule arrays (refusalsOf over lane.rules); view.ts unchanged. prs: 75 rules, 0 problems, no mutable state. Fidelity pins for isProviderUp gained providerWallUntil. Brian suite 2256 pass (+1 wall test).
- S5 · check-station-rules runs the analyzer over all 9 stations (1.7 s) and refuses problems, block-bodied or if/switch rule closures, clock/random/env, module-level let. Only Backlog had findings.
- S5b · analyzer: an opaque call handed only primitive subject values is not a problem (Backlog's createHash stamp). Backlog's isSpecced gate (a closure reading the ledger) became a 'specNotOwed' suspension in the start lane's obligations, like PRs' fixNotOwed (Brian's #516 ledger ruling); press bypass and 'no spec' kept. Shared lane store: a manual effect's assignment is computed as pressed (not stored). Whole tree lint-clean; Brian suite 2258 pass.
- S6 · `bun run station-rules write <dir>` generates rules.reads.ts (closure-root reads, deterministic); check-station-rules fails on stale/missing files and on one name with two different read sets. Files for backlog, pantry, prs, workers. 92 tooling tests; gates = S5.
- S7 · engine Proxy (traced/readsOf) deleted; fidelity tests read committed READS; pins gained only `input` (me), which the subject-only Proxy never saw (isMine, doesOweFix, isParentNotOwingFix, isNotMine, isReviewWanted, isNotClaimedByAnother). Proxy tracer lives on only as the soundness test's oracle, now also checking committed READS. Remaining 'new Proxy' hits are unrelated mocks in worker-delegation.test.ts.
- S8 · engine withReads(checks, READS, subject, input) → each check carries ReadValue[] (value | list length | record size | absent; whole-subject skipped; missing rule throws). explainPr attaches them per lane from the exact subject each lane saw. Board unchanged. Brian suite 2262 pass.
- S9 · engine diff() + wouldOpen(moves) (singles, then pairs of non-opening moves; a move is tried only when its changed leaves meet a failing check's reads). PR MOVES = Fixing on, Reviewing on, Press Fix, Press Review; explain takes {pr} only and each lane carries wouldOpen. 'Starts' = decision start and something outstanding. Limitation (recorded, not fixed): a lane held only by 'nothing owed' has no failing check, so no move is tried — today no move creates fix/review obligations except presses, which the review lane's isNotReviewedAtHead already reads. HYPOTHESES gone. Brian suite 2277 pass.
- S10 · `bun run station-rules reading <dir> <path>` lists rules whose committed reads meet a path (prs gh.promoteFrom → doesOweFix, gaveUpOnMineRefused, isFixable, isLeftToYou, isNotPromoting).
- S11 · lint: a row's value is data or a named helper (no ?:, if, switch, value-picking &&/||/??). PRs view's after-match rewrites (resting→broken, reviewed-here headline) became LIFE and HEADLINES tables; old-vs-new rows identical across 29,442 sampled states before the oracle was removed. Pantry's failed reason moved to a helper. explain carries the row's matched/passedOver evidence with reads; PR-rooted view checks are recorded at construction (WeakSet in on()). Fix round restored isBroken to gatesOf (analyzer learned nested gate tables / selected helper calls). Brian suite 2289 pass, tooling 119.
- S12a · one simplify pass (reads.ts split into program/definitions/findings/reads; dead lookups and exports removed) and the rules-engine README rewritten as the authoring recipe, with an executable example test. Brian suite 2289 pass, tooling 120.
- S12b · reviewer findings fixed (Opus review, 9 verified): mutable module const state refused (collections, mutable objects, produced closures, g/y RegExp); "" intersects every path and helper literals/spreads keep reads; imported lib rules linted and recorded; Bun.env/globalThis.process.env/import.meta.env refused; README calls the closure if/switch refusal a shape rule; lane store tells accounting work|effect and only Backlog presses on effects; policy↔view cycle removed (row evidence composed in store.explain); checks carry readSubject instead of a WeakSet; lint sentences read as refusals. Reviewer's adversarial fixtures re-run: every P1/P2 case now flagged. Residual (noted): an IIFE block inside a rule passes the shape check (reads still found). Brian suite 2295 pass, tooling 164.

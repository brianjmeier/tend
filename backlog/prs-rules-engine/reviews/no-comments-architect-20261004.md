# Post-PR no-comments architecture sketch — 2026-10-04

Scope: only PR finite-verification `model.ts`, `properties.ts` and `properties.test.ts`. No production policy, memory codec, SDK, ledger or generic checker change. Comment-only deletion is already committed as `6ca9be77f` after opening PR 516.

## Ground

The model uses independent Cartesian axes, then `isPossibleMine` filters cross-axis chronology. `sideOfMine` builds current GitHub facts; `ledgerOfMine` reconstructs facts at the fix lane's previous word. Word fixtures pass through the actual `factsOf`, `settle`, `remember` and policy code. Properties consume the same model. Generic fidelity checking moves one top-level axis at a time, and fixed sampling strides depend on axis/value order.

The removed prose explained three our-code facts: `before`/`since` reference the fix word; `fixed`/`reviewed` mean the last lane word rather than completion; validity excludes chronology that cannot happen. These deserve names/predicates, not restored explanations.

## Two independent candidates

- **A — flat event-reference names:** `lastFixWord`, `lastReviewWord`, `baseSinceFixWord`, and five `*RelativeToFixWord` axes; `FixWordTiming`/`FixWordCi` retain every scalar literal and order. Export the one five-observation projection for validity and properties. Name the three existing chronology guards without altering them.
- **B — discriminated lane-owned evidence:** ordered singleton tuples for word location/result, fix observation reference/arrival and CI. This encodes chronology more structurally, but adds object fixtures and pattern matches while still needing cross-axis validity checks. A true guard-free valid-state constructor would group axes or change the generic checker, violating the current fidelity boundary.

The first candidate's initial Sonnet launch failed before work because that route was unavailable; a fresh supported Opus pass produced A. A separate Opus pass produced B. Neither edited code or ran tests.

## Synthesis: choose A

For this local verification model, clear event-reference names plus one observation owner hide the ambiguity without expanding the representation or checker. B is viable but costs more interface/fixture machinery and still needs the same guards. Keep the model flat and production semantics unchanged.

Caller sketch:

```ts
const state: Mine = {
  ...PR_3662,
  lastFixWord: "pushed",
  baseSinceFixWord: "moved",
  conflictRelativeToFixWord: "since",
}
isPossibleMine(state)
isOwedSinceFixWord(state)
```

Use `lastReviewWord` for Theirs. Rename `ciTimingOf` to `ciTimingRelativeToFixWord`. Export `fixWordTimingsOf(state)` once in the same current five-item order; properties use it instead of restating observations.

`isPossibleMine` retains its exact early no-at-head-word branch, its push exclusion of only red-before/change-request-before/dequeue-before (not conflicts/threads), and the at-head since-conflict/moved-base rule. Named local predicates expose those constraints without changing the truth table.

## Implementation/verification fence

Keep every scalar literal, Cartesian axis position/value order, raw cardinality (Mine 1,866,240; Theirs 58,320), possible-state ordering, sampling stride, historical mutation and fidelity expectation. Mechanically migrate all model reads, memo keys and property witnesses. Capture a normalized ordered-state baseline before editing, compare after the rename bijection, and rerun the actual model/property tests plus types. No new module, runtime path, mutable flag, suppression or explanation comment. Stop and report if preserving that fence requires a broader shape.

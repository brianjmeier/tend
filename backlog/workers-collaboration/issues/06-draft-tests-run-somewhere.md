# WC-06 — A context draft's tests run before the press

ID: WC-06
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

The first live run of the replacement flow (WC-05, 2026-09-17, a Kimi K3
Worker on dev-brian) reached the draft in one move — `contextSource`, read
the README, `lanes.ts`, `store.ts`, the lib — and then stalled on the step the
skill asks for: "run the context's own tests in the draft". A draft on a
hosting daemon has no `tend` module to import: the SDK is a builtin the daemon
supplies at build time, `bun test` in the draft fails on the first import, and
there is no Tend checkout on the machine. The Worker's instinct was to extract
the module map from the daemon bundle and shim it — a workaround that would
have run tests against a fake SDK and told nobody.

The ADR (`docs/adr/2026-09-16-agent-context-replacement.md`, decision 3) says
the action "runs the context's own tests" before it stages the replacement;
today `replaceContext` only records the draft and the daemon's `landReplacement`
build refuses a tree that does not compile. Compiling is not passing.

## Outcome

A Worker on any machine can prove its draft before it asks for the press, and
the press's question says what was proved: `n tests passed` beside the file
count, or `tests could not run here` — never silence.

## Shape

Candidates, the first ticket picks one:

1. **The daemon runs them.** `replaceContext` asks the daemon to build the
   draft the way `landReplacement` will and to run `bun test` inside the built
   tree with the builtin `tend` resolved — the same bundler seam, one more
   step. The receipt carries the pass/fail counts into the ask's question.
2. **A test shim the daemon ships.** The hosting daemon materialises a
   `node_modules/tend` alias (types + runtime stubs) next to every draft it
   hands out, so `bun test` in the draft resolves the SDK the way the built
   tree does. Cheaper to build, but a second copy of the SDK surface to keep
   honest.
3. **Tests run at the owner.** `landReplacement` runs the tests on the
   configuration owner (Brian's machine, where the checkout is) as a preflight
   before `contexts.load`, and refuses the load on a red suite. Simplest, but
   the Worker learns the result only after the press.

## Acceptance criteria

- [ ] A Worker on dev-brian runs its draft's tests (or is told, in the
  action's words, that they cannot run here) before `replaceContext`.
- [ ] The confirm ask's question carries the test outcome.
- [ ] The `brian-worker-tend-changes` skill names the step and forbids
  shimming the SDK.

## Comments

2026-09-17 — Filed from the WC-05 live run; the Worker was redirected by
mail to write the tests, trust the daemon's compile refusal, and proceed.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#70 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Daemon build/bundler-seam work with a real unresolved design choice among three shapes touching the daemon's publish/build pipeline — the ambiguity and daemon-lifecycle surface put this above sonnet.

Out of date:

- Only a documentation workaround has shipped so far (commit ed1cb8ec 'the tend-changes skill says a draft's tests cannot run on a devbox and forbids shimming the SDK'); no code implementing any of the three candidate shapes exists — grep for the daemon running `bun test` inside a draft or a `node_modules/tend` shim found nothing. The ticket is correctly still open, contrary to how much other WC-0x work has landed.

Definition gaps:

- The ticket lists three candidate shapes (daemon runs tests / test-shim alias / tests-at-owner) and says 'the first ticket picks one' — no shape has been picked, so an implementer still needs a design decision, not just code, before starting.
- No acceptance criterion says what the confirm-ask's UI text should look like when tests cannot run, beyond 'never silence' — untestable as worded without a literal string or a snapshot test.

Proposed acceptance criteria:

- [ ] Ticket names the chosen shape (1, 2 or 3) in an Open-questions resolution before implementation starts.
- [ ] `replaceContext`'s confirm ask carries a literal test-outcome string ('n tests passed' or 'tests could not run here') asserted by a snapshot/unit test.
- [ ] The `brian-worker-tend-changes` skill's existing 'do not shim the SDK' line is kept, now backed by a real path instead of only a policy statement.

Needs Brian:

- Which of the three candidate shapes (daemon-runs-tests / shipped test-shim / tests-at-owner-preflight) to build — a design tradeoff (cost vs. honesty vs. when-the-Worker-learns-the-result) that reads as Brian's call, though an agent can draft the tradeoff table first.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

### 2026-10-07 — The first Night encountered this gap again

[Night source recovery](../../night-reliability/evidence/2026-10-07/deployment-gaps.md)
records declarations on the devbox but no importable public tend/testing
runtime. Temporary bundles of the source-matched public SDK and production
controller Kit enabled 11 Workers delegation tests and 106 targeted Day
calendar/Night/proposal tests. An authored test importing a private daemon
implementation still lacked that repository implementation. A stand-in is
not a valid distribution solution or a full-suite proof.

Retain WC-06 as the owner: choose and ship a supported source-matched public
authoring/test runtime, prove it on a clean devbox and report what was actually
tested in the reviewable replacement question. No repeated manual copy or
fake SDK is acceptable. Generic third-party dependency capture is separately
scoped in NIGHT-11.

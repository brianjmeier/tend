# WC-06 — A context draft's tests run before the press

ID: WC-06
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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

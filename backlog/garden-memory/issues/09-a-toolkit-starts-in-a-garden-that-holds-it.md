ID: MEM-09
Status: needs-triage
Type: improvement
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# The Lookout starts a guardian's Reviewer itself

**Why**: a toolkit's hand starts a Tendy only inside the garden it acts for (`BESIDE_NEEDS_A_TENDY`, `packages/tend/src/tend.ts:80`), so the hand-off to a guardian is a lease protocol in the Reviewers store: `ask` and `took` keys, a `take` listener every minute on every guardian, `guards` marks, a 15-minute fallback and four of the guard's six states, about 250 lines (`tests/own/toolkits/reviewers/index.ts`, `guardians.ts`).

**What**: core lets a toolkit's own hand start a Tendy, or hand a start, inside another garden that holds the same toolkit with Automations on. The Lookout then starts the Reviewer in the guardian's garden at once, and the lease protocol goes.

**How it is proved**: the guarding tests pass with the `take` listener, the asks and the marks removed.

**Ref**: the simplify pass of 4 Dec on `claude/garden-memory` (altitude 1).

## Comments

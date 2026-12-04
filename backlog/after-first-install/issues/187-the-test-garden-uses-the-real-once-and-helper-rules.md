ID: AFTER-187
Status: wontfix
Status was: todo
Type: improvement
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The test stand-in for a garden uses the real once and helper rules

**Joined into AFTER-266** (The fake garden lands and moves unlike the real one) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: `packages/tend/src/testing/garden.ts` stands in for the daemon in toolkit tests. Since AFTER-104 it shares the start's refusals in `starting.ts` and `namedByTheTool`, but it keeps its own once scope and its own helper rules, so a toolkit test can pass on the stand-in where the daemon refuses. Second review of 1 Dec, the builder's finding 9.

**What**: The stand-in keeps once keys and judges a helper's start by the same code the daemon does.

**How**: Move the daemon's once matching and helper rules into a module both import, then point the stand-in at it. A contract test runs the same once and helper cases against the stand-in and the daemon and expects the same answers.

- 4 Dec: joined into AFTER-266. Brian, 4 Dec: "Merge the 16 into 9."

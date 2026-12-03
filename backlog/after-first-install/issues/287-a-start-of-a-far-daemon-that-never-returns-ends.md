ID: AFTER-287
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A start of a far daemon that never returns ends

**Why**: A start that never settles keeps a machine marked as starting for good: the keep-started loop skips while a start is in flight (AFTER-280) and the Restart press already refused in that state, so the person has no way out but restarting Home. One wait in the placing of a build has no deadline of its own.

**What**: A start has a deadline, after which it is refused in words and the machine can be started again.

**How**: About ninety seconds on the start, from the builder's reading; one test.

**How it is proved**: A start that never answers is refused after its deadline and the next start runs.

- 3 Dec, 20:55 (FD-R548): filed from the review of AFTER-280. Not begun.

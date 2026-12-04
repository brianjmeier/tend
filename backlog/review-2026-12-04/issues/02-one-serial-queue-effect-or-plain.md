ID: REV-02
Status: needs-info
Type: question
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# One serial queue and keyed single flight for the daemon: Effect or plain TypeScript

**Why**: About 15 hand-written `x = x.then(work)` chains and 10 keyed promise maps live in the daemon, four of them verbatim copies (`palette`, `gives`, `attached`, `asks`; `tendies/home-move.ts` too). The simplify pass wrote a plain `serially()` in `apps/daemon/src/scope/serial.ts` (commit 44fd1103c on the unmerged branch `simplify/daemon-b`) and it was left out: `backlog/effect-runtime/spec.md` gives queues to Effect, and AGENTS.md keeps Effect inside the daemon where concurrency is real. Which way is his to say.

**What**: His ruling: Effect (a `Queue`/`Semaphore` per owner, under the one runtime) or a plain helper. Then fold every copy in one wave.

**How it is proved**: The copies gone, `bun run check-runtime` green, the owners' tests unchanged.

**Ref**: [Candidate 6](../evidence/architecture-candidates.md).

## Comments

ID: REV-02
Status: done
Landed: 772bb297e9fb702b7e4275da5ace7813663c2b97
Type: question
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# One serial queue and keyed single flight for the daemon: Effect or plain TypeScript

**Why**: About 15 hand-written `x = x.then(work)` chains and 10 keyed promise maps live in the daemon, four of them verbatim copies (`palette`, `gives`, `attached`, `asks`; `tendies/home-move.ts` too). The simplify pass wrote a plain `serially()` in `apps/daemon/src/scope/serial.ts` and it was left out of the branch: `backlog/effect-runtime/spec.md` gives queues to Effect, and AGENTS.md keeps Effect inside the daemon where concurrency is real. Which way is his to say.

**What**: His ruling: Effect (a `Queue`/`Semaphore` per owner, under the one runtime) or a plain helper. Then fold every copy in one wave.

**How it is proved**: The copies gone, `bun run check-runtime` green, the owners' tests unchanged.

**Ref**: [Candidate 6](../evidence/architecture-candidates.md).

## Comments

**4 Dec, the lead, after two prototypes and a debate** ([verdict](../evidence/effect-verdict.md)): he asked to decide it broadly, "all in on effect and foldkit or prune it". The recommendation is **prune**: Foldkit cannot host the OpenUI React renderer; the Effect 4 port of the link passed every test unedited but came out no shorter (1,010 → 1,030 lines) at about 2.5× the test CPU, behind a scheduler seam that breaks silently between majors; the prune is built and green, takes 39 MB and 6.9% of the daemon away, and leaves one programming model his roles and toolkits share. Then this ticket is a plain `serially()` and keyed single flight in `apps/daemon/src/scope`. Waiting on his word, as it changes `AGENTS.md`'s Architecture.

**4 Dec, his ruling**: "prune effect then". Effect is gone from the daemon (the prune landed on this branch). This is now a plain `serially()` and keyed single flight in `apps/daemon/src/scope`, folding every copy in one wave.

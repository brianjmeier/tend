# UPK-199 — The install gate decides by events, not by how fast a busy Mac is

ID: UPK-199
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-298 (report 167). 0.0.1-alpha.175's gate failed twice while six Upkeep builders ran (load 31-46), and nothing was published. Four tests depended on machine speed or ordering, not on the code under test:

1. `packaged-daemon.behavior.test.ts` "HTTP 200 with an oversized body cannot pass readiness" got "Daemon readiness timed out after 700 ms". The probe in `tooling/verification/packaged-daemon.ts` treated "exceeds 16 KiB" as a retryable failure, so the test only ever ended when its 700 ms deadline fired.
2. `tooling/station-rules/prs-soundness.test.ts` sampled ~25,000 PR states (stride 53/7) and ran 80-196 s.
3. `runtime-resources.behavior.test.ts` copied the source tree and froze a manifest in `beforeAll` on bun's 5 s default; under load the hook timed out (reported as "(unnamed)") and its abandoned `expect` fired as "an unhandled error between tests".
4. `conversation-host-refusal.test.ts` prompted once the conversation was idle, but the host holds a refusal move (`governing`) until its strategy returns, after the retried prompt has already gone idle, so the prompt met "The conversation is moving to another agent".

## What

1. An oversized health answer is a final refusal, not "not ready yet": the probe fails at once with "The health response exceeds 16 KiB." The test asserts that exact error under the production budget; only the startup-timeout cases keep the 700 ms deadline, and only the ignore-term cases the 300 ms shutdown. Every process-starting test in the file names a 30 s budget.
2. The soundness property samples with strides 4001/509 (~17,000 rule checks, seconds). `TEND_LONG_PROPERTIES=1` restores the long 53/7 run with a 10 min budget.
3. The frozen copy is a memoized step each named test awaits, with a 120 s budget for process start under load; a failed freeze throws with the harness's stderr inside the test that met it.
4. The two return-after-refusal tests await the host's "Moved to fake-b" note, its last act before releasing the move, before the next prompt.

Also: the fault harness's `afterAll` (stops daemon, tunnel and ssh master) names a 60 s budget.

Left alone: `tooling/benchmarks/mobile-streaming-performance.test.ts` measures in-process wall-clock on purpose (a performance budget, no process start); the fault harness's 30 s recovery bound is the schedule it tests.

Tests: the four files run under four `yes` loops plus `--parallel=8` passed 5 times in a row at load 15-29; a full `bun run tooling/test-shards.ts` gate ran while other builders were running.

## Comments

- Landed in the commit carrying `R-298 · UPK-199`.

# UPK-225 — One test budget per machine: the install gate goes first, and the named tests stop timing the machine

ID: UPK-225
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-331 (report 197). Publishing alpha.185 took three install runs: run 2 failed and run 3 passed only on the shard runner's retries. The Mac sat at load average 40–60 on 16 cores while up to six builders ran their own suites. `tooling/test-shards.ts` sized its workers to the machine as if it were alone (`idleCores` from the load average), and every runner did the same: the gate, `bun run test`, and sync-setup's station tests. Several tests measured the machine's speed: a 10 s wall cap on a CPU-time bound, testing-library's 1 s `waitFor` deadline, a 1 s poll deadline in the phone gateway fixture, a real-timer status probe, and a PR rule model walk of every state (302–500 s).

## What

- `tooling/test-slots.ts`: one machine-wide budget of test cores in `~/.cache/tend/test-slots`, one holder file per runner, guarded by an exclusive-create lock file. A lock or holder left by a dead process is cleared. A builder's runner takes its share and leaves room for one more runner: `ceil(budget / (others + 2))`, capped by what is free. The install gate (`test-shards.ts receipt`, run only by `install:local`) waits until half the cores are free, then takes all that is free. While the gate waits or runs, every builder takes one core. A runner that has to wait says `waiting for a test slot (gate running)` or `waiting for a test slot (N other test runs hold the cores)`.
- `runShards` takes its slot before it spawns anything, sizes its workers to the grant, and releases the slot when it ends. `workersFor` runs one worker per shard when the grant is too small for two each. `RunOptions.cores` became `slots`. `machineRuntime(root, priority)` binds the file book and caps the grant at `idleCores`.
- PR rule models (`tooling/station-rules/prs-trace.test.ts`): the walk is capped by steps. It visits states spread evenly across each model and makes at most 500,000 rule checks per model. Today it makes 257,202 (mine) and 247,182 (theirs), in 1.8 s, against 302–500 s before.
- Isolate CPU bound: the test asserts the child's own CPU time (≈ `cpuSecondsOf(250)` s), not a 10 s wall cap. The bound is the kernel's CPU-time limit, so the CPU clock is the clock this test needs.
- Program availability (C8): the host runs on a test clock that never advances, so the status probe's budget cannot run out on a slow machine.
- Pinned pending route: `waitPrivateFixture` waits for the condition itself instead of a 1 s deadline, and the reproof test waits until the grant calls have actually risen, not until the pending line appears.
- Deep history and the Mermaid appearance flip: `test-dom.ts` sets testing-library's `asyncUtilTimeout` to 20 s. A `waitFor` deadline guards against a hang; it is not what these tests measure.
- Station transfer files: the test is real IO over 4,096 files with no clock in it. Its hang guard goes from 30 s to 120 s, and the shared budget stops the oversubscription that slowed it.

Tests: `tooling/test-slots.test.ts`: three builders started together hold their shares and never more than the budget, and a fourth waits until one frees. The gate waits for half the cores and preempts builders, which then take one core each. A dead runner's cores and a dead owner's lock are freed. `tooling/test-shards.test.ts`: a run takes its slot before spawning, sizes its workers to the grant, and releases the slot whether or not the run failed. Under 32 to 48 busy-loop processes on 16 cores, these all passed: the isolate test (15 s; it failed at 10 s before), deep history (11–13 s; it failed every time before), C8, the remote-stations file (177 tests) and the transfer test (11 s).

fseventsd: a user-level recursive FSEvents watch over `$HOME`, `/private/tmp` and `/private/var/folders` counted about 465 events a second at load 95, with fseventsd at 173% CPU. About 80% came from the test suites' own scratch directories, `/private/tmp/tend-tests-core-*` and `tend-tests-examples-*`: tests that make git repositories, state documents and fixtures. Most of the rest came from Claude Code plugin cache clones under `ai-sharing/brian-setup/claude-code/.claude/plugins/cache`. Builders' checkouts, their `.cache` directories and Tend's watchers barely appeared. fseventsd journals every event on the volume whether or not anything watches it. So the storm is the volume of concurrent suites, and excluding a path cannot stop it. The shared budget caps it, and nothing was moved.

## Comments

- Landed in the commit that carries this ticket (trailer `R-331 · UPK-225`).
- (d), the keeper running install:local while builders are active and publishing on the first run, can only be checked once this is installed and the keeper runs the next release.

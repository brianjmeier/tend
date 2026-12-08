# CS-25 — Tests that fail only under the full suite's load are made deterministic and fast

ID: CS-25
Status: ready-for-agent
Type: bug
Created: 2026-12-07
Project: core-stability
Spec: [Core stability](../spec.md)

## Why

On 7 Dec, during the landings that removed handing (`backlog/own-toolkits/remove-handing.md`, through release 0.1.60), each of the tests below failed in a full `bun run test` run and passed when its file was run alone. A landing then reruns the whole suite (~80 s) to tell load flake from a real failure, and a real failure in one of these tests reads as flake. Each one waits on real time, a real process or a bench-time budget that full-suite load stretches.

| Test | Symptom under the full suite |
|---|---|
| `apps/daemon/src/compose-listeners.test.ts`, "devbox runs the listeners of the Tendies it hosts, and the machine you sit at runs Home's" (two tests) | Setup waits for the fake devbox link to become connected and gives up after 10 s of bench time: "nothing more was due within 10 s of bench time while waiting for (seen) => seen[0]?.link.kind === \"connected\"" |
| `apps/daemon/src/compose-listeners.test.ts`, "the peer's turn ends with no result: the listener mails it through messages.mail…" | Took 4.4 s |
| `apps/daemon/src/compose-far.test.ts`, "a letter kept across a restart of the daemon that keeps it still arrives once the link is back" | The Tendy read "working" instead of "idle" right as its turn ended |
| `apps/daemon/src/compose-far.test.ts`, "words said on devbox to a Tendy at Home reach it in the person's hand…" | The Tendy read "working" instead of "idle" right as its turn ended |
| "Move Home here on devbox" (reported in `apps/daemon/src/compose-peer-b.test.ts`; the tests with that name are in `apps/daemon/src/compose-peer-a.test.ts`) | Failed under load, passed alone |
| `packages/world/src/real-run.test.ts`, "an abort sends TERM first, which a program can trap and act on" | Timed out at 5 s |
| `tests/tracer/saving.test.ts` and the tracer run of `tests/own`: `tests/own/toolkits/upkeep/hostile.test.ts` (Upkeep's hostile-input and hostile-parser test) | 2.3 to 2.6 s against its 2 s limit; 0.5 s alone |
| `apps/daemon/src/compose-upkeep-b.test.ts` (also run from `compose.test.ts`), "a closing commit made as an ours merge with a main that moved…" | Hit its 5 s timeout under load; 1.35 s alone |

## What

- Each test above passes ten full-suite runs in a row with no rerun, and none takes over 2 s.
- A wait on a state the code reaches (link connected, turn ended, Tendy idle) waits on that state through the interface, not on bench time or a real sleep; a check made right as a turn ends reads the state after the turn's end is published.
- A test that spawns a real process or real git keeps its work small enough to stay under 2 s with the suite running beside it, or moves to the controlled processes in `packages/world`.
- No timeout is raised to make a test pass.

## How

- Run each file alone and under `bun run test` with timings, and find what each waits on.
- For the compose tests, find the step that settles late under load (the fake link's connect, the turn-end state write) and wait on its outcome.
- For `real-run.test.ts`, find how much of the 5 s goes to the shell starting under load, and whether the trap test can wait on its "ready" file instead of a fixed budget.
- For the hostile and ours-merge Upkeep tests, find the heavy part (input size, git calls) and cut it.

## Found

- The devbox listener tests (all six in that describe share one pair): the fake pipe's `run` composes the devbox daemon, and the resting bench did not count it. Between that start's counted IO the bench saw nothing open, stepped through Home's due timers and gave up with the link still down. Under load the start spans more loop turns. Reproduced in 4 of 16 concurrent runs of the describe (12 failures, link `down`, `start: starting`). The pipe's `run` is now counted on the bench (`clock.counted("pipe.run", ...)`): 32 concurrent runs of the describe and 24 whole-file runs, 8 at a time, pass; the slowest test took 1.4 s at 16 at a time. Landed: d472a51a6c
- "the peer's turn ends with no result": not reproduced. It took 0.5 to 0.65 s with the file run 6 to 12 at a time, with 16 to 24 busy loops beside it, beside the other compose files, and in the full daemon suite at `--parallel=8 --no-isolate`; 0.2 s in a full `bun run test`. Its only real resources are the code build in `compose` (0.03 to 0.35 s) and the real isolate process each look spawns (40 to 60 ms each, four per test). Open: catch a slow run with the step timings to name what took 4.4 s.
- "words said on devbox to a Tendy at Home…": the test read `tendies.state` once, as soon as the transcript held the agent's row. That row is whole when the program's words end, before the turn's end is published, so under load the read landed between the two and saw `working`. Reproduced in 4 of 30 runs (20 of the two tests and 10 of the whole file, all at once). It now waits on the bench (`pair.clock.until`) for the state to read `idle`, as the far-Tendy test beside it does.
- "a letter kept across a restart…": not the state read. Once the link was mended, `bodiesSeen` leapt the clock 1 s per 25 ms of real time, 40 times, whatever was still in flight, so a restarted Home's redial and delivery that took over about a second of real time under load ran out of leaps with nothing delivered ("40 leaps of 1000 ms went by…, and the last look saw []"). Reproduced in 4 of the same 30 runs; once also in "with the link cut, mail each way…", which uses the same helper. `bodiesSeen` now waits on the resting bench (`clock.until`), which steps only to the next due timer once the counted IO has settled. After both fixes: 20 runs of the two tests beside 10 whole-file runs, three rounds, with no failure; the slowest of the two took 1.03 s; the file passes alone. Landed: f0e3661fd1
- "with the first machine cut off, Move Home here on devbox claims Home…" (`compose-peer-a.test.ts`): once the link was mended the first machine wrote Home's aside folder twice, once inside the turn that drops Home and again after that turn ended (`homeStep` in `tendies/index.ts`). The roots look saw devbox as soon as the drop was published, and the aside look (`textUnder`, a real-time `until`) then listed a temporary file of the second `writeDurable` that was renamed before it was read: ENOENT on `home-aside/…/.parts.json.….tmp`. Full-suite runs and 20 to 60 concurrent runs beside the compose files and busy loops did not hit it; with the leaps paced 1 ms apart instead of 25 ms, standing in for work that runs slow beside the leaps, 6 of 20 runs failed with it. Both looks now wait on the resting bench (`pair.clock.until`), which looks only after counted IO has settled, so the second write is done before the folder is read. After: 20 runs paced at 1 ms and 20 runs at once beside the compose files and 8 busy loops pass (slowest 1.6 s, its setup's build under that load), and the file passes alone. "…devbox shows Home unreached…", the other test with that name, reads unreached as soon as the link is cut and was not a cause. Landed: b7d2c4fcb2
- "an abort sends TERM first…" (`packages/world/src/real-run.test.ts`): not the trap and not the shell starting slowly. The test hung in its first step, `fifo()`, whose `mkfifo` ran through `realRun`. `realRun` spawned with `node:child_process` and waited for the child's `exit` event and its pipes' `close`; under `bun test` with load, Bun's `node:child_process` now and then set `exitCode` to 0 and ended both pipes without ever emitting `exit` or `close` to the listeners, so the run never resolved. It hit only the first spawn of a test process, reproduced with `/usr/bin/true` as well as `mkfifo`, and did not reproduce under plain `bun` or with `Bun.spawn`. The file run 12 at a time beside 16 busy loops failed 3 of 36 and 8 of 48; the next test in the file, waiting on its own `fifo()`, often timed out with it. `realRun` now spawns with `Bun.spawn`, hands the child its input as `stdin`, and waits on `exited` and the two pipes read whole. The TERM test also runs on a manual clock, so the 2 s grace before KILL can never fire under it. After: 216 runs of the file 12 at a time beside 16 busy loops pass (the slowest whole file 0.45 s), 20 runs alone pass, and a full `bun run test` passes. Still open: `processes.group` and `processes.pipe` spawn through `node:child_process` and wait on the same `exit` event. Landed: f312f72c08
- Upkeep's hostile test (`tests/own/toolkits/upkeep/hostile.test.ts`, run alone and by the tracer in `tests/tracer/saving.test.ts`): no clock, timer or process. The test that ran over was "a verdict's words and a spec shown to a Reviewer: every line stands marked…", pure CPU at 0.48 s alone. Its 154 inputs include 56 that are 200,000 line breaks, and `marked` split each into 200,000 lines, prefixed each and joined them; the test then split the result again to look at every line. Under load that work stretched past its 2 s limit: the file run 24 at a time beside 16 busy loops failed that test in all 24 runs, at 2.35 to 2.41 s. `marked` now makes one `replace` of each line break with a new line and the mark (the same text, checked on every input), and the test looks for an unmarked line with one pattern that also reads U+2028, U+2029, U+0085 and CR as line breaks, so it now fails when `marked` misses one of them, which the old check of `\n` alone did not. Alone it takes 0.16 s. After: 48 runs of the file 24 at a time beside 16 busy loops pass, the slowest test in them 0.94 s, and the Upkeep folder passes alone. Landed: 7fce536b54
- Seen in one full run on 8 Dec beside that fix, passing alone and in the rerun: "a listener the Builder wrote changes its role…" in `compose-listeners.test.ts` read `builder` where `fixer` was due, and "a Builder on devbox ended through Home…" failed again.
- Not yet looked at, seen while reproducing the above in three full runs on 7 Dec: the first, with busy loops beside it, failed "a Builder on devbox ended through Home ends the reviewer that stands under it on devbox too" (1.2 s) and the two "decides as 0.1.7's walk did…" ladder tests; the second failed the tracer's "the examples type-check and pass their own" in `tests/tracer/saving.test.ts`; the third passed.

## Ref

- `backlog/core-stability/issues/22-tests-race-short-real-sleeps.md`
- `docs/agents/landing.md` (the load-flake rerun rule)

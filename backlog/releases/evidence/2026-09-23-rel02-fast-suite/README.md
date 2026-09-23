# REL-02 fast suite: evidence (2026-09-23)

Terminal captures from a 4-CPU cloud sandbox, running as root with Bun 1.4.2.
Other agents' suites shared the box, so each capture gives the load.
Branch: `claude/rel02-fast-gate-linear`. Plain main: `e35a31b0`, the branch's
base, in a detached worktree.

## The sharded suite (code head `c86cec30`)

| file | what it shows |
|---|---|
| `01-shards-before-after.png` | each target run alone, main against the branch, with the load for each, the CI-equivalent time and the failure lists |
| `02-two-parallel-runs.png` | the two full parallel runs; the two contention tests pass 47/47 and 23/23 in both |
| `03-local-ci.png` | every local CI job at `c86cec30`, with main's results |
| `04-parallel-run-replay.webm` | a replay of run 2's log |

## The kit tip wait and the relay grace (code head `5762f556`)

| file | what it shows |
|---|---|
| `05-tip-on-the-kit-clock.png` | `TIP_DELAY_MS + 1_500` is in `tip.test.tsx` at `2c6b9ed7` and gone at `5762f556`. The file has no `waitFor`, no fake timers and no `timeout:`. Its 8 cases pass in 0.59 s: the delay on the kit's clock, a move restarting it, a tiny move not restarting it, a leave or a press disarming it, a leave closing a standing tip, focus with no timer, and a stood delay of none. |
| `06-relay-grace.png` | The relay auth grace. The Bun host proves the grace on its injected clock at 100 ms (3 ms). The workerd hosts keep `WALL_CLOCK_SUITE_AUTH_GRACE_MS = 1_000` and the case has no `authGraceMs + 10_000` budget. The grace case is last in the suite, so it waits only what the cases before it left of the 1 s: 494 ms after 0.52 s of cases in `worker.test.ts`, and 0 ms after 1.21 s in `worker-fenced.test.ts`, on a loaded box. The 1 s is kept because 100 ms lost the auth race in 4 of 8 loaded runs, and 1 s lost it in 0 of 8 (`.scratch/rel-02/2026-09-23-grace-under-load.md`). |
| `07-local-ci-linear.png` | Local CI at `5762f556`, each job run alone. ui: 1890 pass, 0 fail. examples: 1399 pass, 1 fail. core, which holds the relay suite: 2051 pass, 2 fail. `check-types` and `check-deps` exit 0. Every failure also fails on plain main `e35a31b0` with the same name: the two root-`chmod` cases and the git 2.43 grep-order case. |

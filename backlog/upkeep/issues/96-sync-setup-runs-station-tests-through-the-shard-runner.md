# UPK-96 — sync-setup runs the station tests through the install gate's shard runner, not plain `bun test`

ID: UPK-96
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-157 (report 66). Copying a station fix into ai-sharing with `bun scripts/sync-setup.ts <contexts>` failed whenever the Mac was busy, which is almost always while builders work. R-150's fix (7caf2e7) was refused 4 times at load 23–48, each time on 5s timeouts in tests it doesn't touch (prs/properties, prs/squash, upkeep/landing, tunnels/tend.view). The keeper's run took 635s: 3,500 tests, 6 fail, 3 errors.

Cause: `examples/stations/brian/scripts/sync-setup.ts` ran `exec(["bun", "test"], source)`, one process with Bun's 5s default per-test timeout. The install gate's shard runner (`tooling/test-shards.ts`) gives the same tests `--timeout=30000`, parallel workers sized to load, the examples shard's isolation, kept timings, and one rerun of the files that failed. sync-setup had none of these.

## What

- `tooling/test-shards.ts` exports `ShardRuntime` and `machineRuntime(root)`, which spawn, clock, cores-from-load, timings, scratch and output on this machine. The test-shards CLI and its `receipt` command both use it now.
- sync-setup takes `tests: { runtime, files }` and calls `runShards` with the `examples` target, so the settings come from the gate's own code. Its main finds the files with the gate's own `discoverTestFiles` + `assign` and keeps the examples files under `examples/stations/brian/`. So the tests run from `examples/` with the gate's flags and bunfig.
- A file that fails twice still refuses the sync. The refusal prints the shard table, with `[examples] failed: <file> > <test>`. A test that passes on its rerun is named as flaky and lets the sync through. Both outcomes print `The stations' tests passed|failed in Ns.`
- `examples/tsconfig.json` adds `DOM.AsyncIterable` so the examples type check accepts the runner's `for await` over a `ReadableStream`.

## Comments

- Tests in `scripts/sync-setup.test.ts` all failed against the old sync-setup:
  - The test step runs from `examples/` with `--timeout=30000`, `--parallel=<workers>`, `--isolate`, the kept `examples.json` timings and `--update-timings`, and prints the wall time.
  - A fail-then-pass reruns only the failed file, lets the sync write, and names the test as flaky.
  - A fail-twice refuses by file and test, and nothing is written.
- Measured on the Mac at load 24–28, against a throwaway copy of the setup tree in /tmp, after rebasing on `d3c68f4`: 45 files synced. The station tests took 290.8s (3,547 pass, 4 skip, 212 files, `prs/properties` flaky and passed on its rerun). The whole sync, type check included, took 363s. Before, the tests alone took 635s and failed.
- R-150's fix (7caf2e7) is an ancestor of f2a6439, which ai-sharing was already synced to (`6706fc3c21`). The real sync of this commit therefore carries R-150's fix and everything after it.
- Gates: `check-types`, `check-deps`, `sync-setup.test.ts` + `test-shards.test.ts` (39 pass), and the repo-wide station-source tests (204 of 206 at the default timeout and load ~24). The two that failed, `station-source-bundle` "Backlog transfers its report Apply contract" (5012ms) and `ui-audit/isolation` "served harness owns SIGTERM" (20s), both pass at `--timeout=60000` and load 39 (13 pass). Neither touches this change.
- Size: reload.

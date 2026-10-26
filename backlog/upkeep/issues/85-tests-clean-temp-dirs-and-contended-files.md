# UPK-85 — Tests clean up their temp dirs, and two contended test files get fast

ID: UPK-85
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-146 (report 61). Brian's shared `$TMPDIR` held about 112k entries, nearly all left by tests, and daemon tests crawl in a crowded `TMPDIR` (`station-hosting.test.ts`: 101s, against 11s in a fresh one). UPK-84 gave each gate attempt a fresh `TMPDIR`, but a builder's own `bun test` still uses the shared one. Two files also failed at load ~50, even run alone:

- `install-station-types.test.ts`: its `beforeAll` (15s limit) ran the station-types installer over the real served surface. The installer fully type-checked 150 source files and 824 files in all, about 19s of CPU, and a later test ran it a second time.
- `remote-source-publication-authority.test.ts`: "crosses 300 generations" ran 300 durable issue/accept/retire rounds against a 30s limit.

Causes: test files called `mkdtemp` and removed the dirs only on success, or never; the shared helper `apps/daemon/src/test-support/temporary-directories.ts` existed, but only 14 files used it. And the two files did large fixed-cost work that slows badly when the CPUs are busy.

## What

- **One temp-dir helper.** `temporaryDirectories()` (removes everything it made in `afterAll`, whether the tests passed or failed) now has a test of its own, `temporary-directories.test.ts`. That test runs a real `bun test` on a file with a passing and a failing test, then checks that both dirs are gone. 87 daemon test files moved from `mkdtemp(join(tmpdir(), …))` onto it (an AST codemod; prefixes and behaviour unchanged). Also by hand: `station-hosting.test.ts`'s one leftover raw `mkdtemp`, and `resting-transcript.test.ts`, whose stores now sit inside one helper dir, so the `<dir>-moved` siblings its tests rename into are removed too.
- **The gate's TMPDIR.** Already done by UPK-84: `attempt` in `tooling/test-shards.ts` removes each attempt's `TMPDIR` in a `finally`, after a pass or a failure (`test-shards.test.ts`, "every attempt runs with a fresh TMPDIR …"). Nothing to change.
- **install-station-types.** The installer emits declarations with `noCheck`, which gives the same `.d.ts` files without re-checking every function body. A contract check still refuses a broken contract: it type-checks the emitted declarations with the editor tsconfig the stations use, and syntax and declaration-emit errors still refuse. A served module that refers to a type stations cannot see (e.g. `Bun.BunFile`) is refused with "Cannot find namespace 'Bun'". Syntactic diagnostics are read only for our own sources, not the 670 library `.d.ts` files. A real install drops from about 19s to about 10s of CPU.
  The installer takes the served surface as a required argument (`SERVED_SURFACE` for `bun run install-types`). The test installs once over a six-file fixture surface: the `beforeAll` seeds an older install, so the one install is also the reinstall. It still proves the mechanics against the real vendored React/Node types, the lucide facade and the editor tsconfig: emit, vendoring, a station and view typechecking clean, an unserved import named, regeneration over an older build, and stamping. The real-contract assertions that were strings in the test (`Terminal.spawn` returns a retirable operation, `tend.manage` is synchronous, the conversation footer and tool-body props) are now real files in `examples/test-support/served-contract/`. `check-types:examples` type-checks them against the real surface, and the view-pipeline test bundles that view.
- **remote-source-publication-authority.** The bounded-authority test runs 4 × its grant limit (12) generations instead of 300. A grant, receipt or retirement record kept past its round breaks the per-round count of one at once and overflows the limit of 3 by round 4, and the authority's bytes grow only with ordinal digits (512 → 516 bytes over 300 rounds).
- Not deleted: the existing ~112k leftovers in Brian's `TMPDIR`. Brian can clear them by hand when nothing is running (`$TMPDIR/tend-*` and the other prefixes the tests use).

## Comments

- Tests: `temporary-directories.test.ts` (a passing and a failing test's dirs are both gone; red when the helper's cleanup is removed); `install-station-types.test.ts` (one install over a fixture surface; reinstall over an older build); the real-surface contract in `examples/test-support/served-contract/` under `check-types:examples`; the bounded-authority test at 12 generations. A real `bun run install-types` into a scratch config still installs, and the moved contract station type-checks clean against what it emitted.
- Leak check: the whole `apps/daemon` suite (249 files, `--parallel=6`) run with a fresh `TMPDIR` left **139** entries before and **4** after. The 4 are tool caches written by programs the tests spawn (`.bun-*.dylib`, `jiti`, `node-compile-cache`, `opencode`), not dirs a test made.
- Load (each file run alone with `--timeout 30000` and a fresh `TMPDIR`, base `8f72c50` against the fix, alternating). Five runs in a row alongside a full parallel gate run and other builders' suites, load average 36–72:
  - `install-station-types.test.ts`: before 33.4, 26.5, 25.0 (failed: `beforeAll` timed out), 14.3, 19.2s; after 7.9, 5.9, 14.6, 3.6, 2.7s, all passing. Earlier runs at load 44–66 had the base failing every time (34–74s). Whole-file CPU: 32.9s before, 14.8s with the faster installer, and less with the fixture surface. A real `install-types`: about 19s of CPU before, 9.7s after.
  - `remote-source-publication-authority.test.ts`: before 36.9, 71.5, 29.2, 11.3, 25.4s; after 17.5, 26.8, 39.7, 9.3, 15.1s, all passing. The bounded-authority test went from 8.9s to 0.5s, and in earlier series the base failed it at load 43–49. The file's two other heavy tests ("all 256 peers …", "near-limit distinct-field legacy …") keep their 90s limits; their 256 is the property itself.
- Gate: `bun run test` passed with every shard green and nothing flaky (15,190 tests, 262s wall).
- Seen and not changed: under load, `machine-provisioner-adversarial.test.ts` ("failed daemon health retires only the captured exact launcher …", "normal and damaged-active retirement …") times out and can hang a `--parallel` machines run. Base `8f72c50` does the same (one hang and two failing runs in six), so it is not this change; it is a candidate for its own ticket. Not moved either: the 19 files that carry their own hand-rolled cleanup shim (they already clean up), and the few `mkdtemp("/tmp/…")` callers that need short socket paths.
- Size: reload. Tests and tooling only, plus the station-types installer, which only runs from a repo checkout (`bun run install-types`, or the daemon spawning it when the repo inputs are present); the installed app is unchanged.
- Landed in the commit that adds this ticket.

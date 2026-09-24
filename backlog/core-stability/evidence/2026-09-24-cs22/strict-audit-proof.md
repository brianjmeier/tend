# CS-22 strict audit proof after REL-02

Code head: `codex/cs22-after-rel02@da6c718db` on exact `main@0674faf8ad3debeffd7a9bafbc269c9e148a9571`. This evidence commit follows the code and classification commits without changing tests. The branch is local and unpublished.

## Complete changed-file one-pass

```sh
git diff --name-only 0674faf8a..HEAD -- '*.test.ts' '*.test.tsx' | xargs bun test
# local sockets allowed; 1606 pass, 46 skip, 5 fail, 4 errors
# 1657 tests across all 72 changed test files; 707.39s
```

Full log: `/private/tmp/tend-cs22-all-changed-once.log`. The 46 skips include macOS-inapplicable Linux process cases. All five failed tests were in `apps/daemon/src/contexts/context-hosting.test.ts`: first remote preparation, queued reload promotion, duplicate queued reloads, cross-directory id claim, and successful view history. Each exceeded Bun's unchanged 5-second test timeout; the first also saw the previous failure message before its recovery report. No other changed file failed. A focused run of those five on exact `main@0674faf8a` failed queued reload promotion and view history (3 pass, 2 fail, 1 unhandled error); on the CS-22 head it failed those two plus cross-directory claim (2 pass, 3 fail, 2 errors). Logs: `/private/tmp/tend-cs22-context-five-base.log` and `/private/tmp/tend-cs22-context-five-head.log`. The only CS-22 diff in that file removes the `eventually` helper's 3-second cutoff; none of the five failing test bodies uses that helper. This is evidence of an existing loaded scheduling weakness, **not** a clean all-file gate. It does not prove that every individual failure is base-reproducible.

## Loaded 20x focused proof

While the focused commands ran, four independent representative shard loops repeatedly executed these real test files: core `runtime/deadline.test.ts` (1,440 runs), contexts `context-view.test.ts` (22), UI `sheet/divider.test.ts` (1,450), examples `lib/git-status.test.ts` (1,617). All companion runs exited zero; `/private/tmp/tend-cs22-load-{core,contexts,ui,examples}.log` and `/private/tmp/tend-cs22-load-counts.txt` are the terminal captures. The loops were stopped and joined after the focused commands.

```sh
bun test --rerun-each=20 apps/daemon/src/runtime/serial-worker.test.ts apps/relay/worker-home-fence.test.ts apps/relay/worker-machine-enrollment.test.ts apps/daemon/src/machines/provision-gate-seal.test.ts apps/daemon/src/phone/sealed-line.test.ts apps/daemon/src/transport/daemon-channel-client.test.ts apps/daemon/src/conversations/process-groups.test.ts apps/relay/relay.test.ts
# 3780 pass, 740 Linux skips, 0 fail; 4520 invocations across 8 files, 32.92s
bun test --rerun-each=20 apps/relay/worker-machine-enrollment-runtime.test.ts apps/relay/machine-enrollment.test.ts apps/daemon/src/machines/machine-link.test.ts apps/daemon/src/machines/machine-enrollment-client.test.ts apps/daemon/src/phone/home-link.test.ts apps/daemon/src/machines/remote-source-publication-relay.test.ts tooling/verification/fault-harness/reconnect.test.ts
# 1120 pass, 0 fail; 1120 invocations across 7 files, 57.23s
```

The unedited outputs are `/private/tmp/tend-cs22-loaded-eight-20x.log` and `/private/tmp/tend-cs22-loaded-links-20x.log`. These are **15 focused files**, not every one of the 72 changed files. The companions are representative workloads, not four complete shards.

## Native Linux process proof

Docker used only an existing local image and locked dependency forest; no image download or package install. Source and dependencies were mounted read-only, networking disabled, and the process ran as UID 1000:

```sh
docker run --rm --network none --platform linux/arm64 --user 1000:1000 \
  -v /private/tmp/tend-cs22-rel02-replay:/work:ro \
  -v /private/tmp/tend-install-latest-main/node_modules:/private/tmp/tend-install-latest-main/node_modules:ro \
  -w /work oven/bun:1.3.5-debian \
  bun test --rerun-each=20 apps/daemon/src/machines/provision-gate-seal.test.ts
# 740 pass, 0 fail; 4400 assertions, 22.26s
```

Capture: `/private/tmp/tend-cs22-linux-fence-loaded-20x.log`. A one-pass native Linux run also passed 37/37. An exploratory `oven/bun:1.4.2` **amd64 emulated** run failed three cases; exact main failed the same three under that image. The native arm64 Bun 1.3.5 run is the matching Linux proof; the emulated failures are not counted as CS-22 regressions.

## Gates and remaining limit

`bun run check-types`, `bun run check-deps`, and `git diff --check` passed on code head `da6c718db`. Logs: `/private/tmp/tend-cs22-final-types.log`, `/private/tmp/tend-cs22-final-deps.log`. The 106-hit candidate classification is in [deadline-sweep.md](./deadline-sweep.md). An isolated four-file temp-fixture run earlier on this replay passed 39 tests with `tend-*` directory count 0 before and 0 after; its command and log are in [rel02-replay.md](./rel02-replay.md).

**Strict acceptance is still open.** The exact-head all-file run failed five 5-second context-hosting cases, only 15/72 changed test files received loaded 20x, and the companion workloads were not the four full shards. A provider merge will also require one final selective replay onto new main. No test-runner timeout was raised and no banned mock/fake timer was introduced.

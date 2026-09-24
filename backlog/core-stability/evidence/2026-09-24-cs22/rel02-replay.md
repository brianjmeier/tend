# CS-22 selective replay after REL-02

Code branch `codex/cs22-after-rel02` starts at exact `main@0674faf8ad3debeffd7a9bafbc269c9e148a9571` (REL-02 and CS-21 merged). The code tip before this evidence note is `0b80d6c28`. This is a local, unpublished replay of independent CS-22 work. It does not claim strict CS-22 completion.

## Integration boundary

REL-02 already owns the process-group registered-sleep `TestClock`, the channel request timer and owner reporter, and the relay authentication timer. The old CS-22 process-group, channel timer and relay authentication hunks were dropped. The channel test retains only CS-22 temporary-directory cleanup and the caller-cancellation outcome wait. The session-host test retains REL-02's no-spy owner reporter. Main's board comment procedures and CS-21 tree remain in place. No production source file changed.

This replay changes 36 test files and one test-support helper. Fixture directories are tracked for removal in `afterAll`/`afterEach`. Positive-result timeout races now await the event and assert its result or state; `serial-worker` and the provision-gate cases prove progress while held work remains held, then await completion after release. Relay control/lookup cases await the result and check protocol output. The 250/300/100/500 ms liveness sentinels were removed under Brian's 2026-09-24 ruling. No test timeout was raised; no banned mock or fake timer was introduced. The daemon-channel RPC/view feature deadline remains a real 20 ms request timeout, driven by REL-02's injected timer; its result is awaited instead of raced against another short sleep.

## Exact code-tip terminal captures

Existing locked dependencies were linked; none were installed. The first 20x command in the sandbox failed 720 socket fixtures because the sandbox denied port-0 listeners (`Failed to start server. Is port 0 in use?`), with 3,060 pass and 740 Linux skips. The identical command with local socket access passed:

```sh
bun test --rerun-each=20 apps/daemon/src/runtime/serial-worker.test.ts apps/relay/worker-home-fence.test.ts apps/relay/worker-machine-enrollment.test.ts apps/daemon/src/machines/provision-gate-seal.test.ts apps/daemon/src/phone/sealed-line.test.ts apps/daemon/src/transport/daemon-channel-client.test.ts apps/daemon/src/conversations/process-groups.test.ts apps/relay/relay.test.ts
# 3780 pass, 740 skip, 0 fail, 18640 assertions; 4520 test invocations in 31.55s
bun run check-types
# core, UI, examples: pass
bun run check-deps
# 847 source modules and 159 daemon modules: pass
```

The unsandboxed terminal log is `/private/tmp/tend-cs22-rel02-repeat20-sockets.log`; the sandbox failure log is `/private/tmp/tend-cs22-rel02-repeat20.log`. A separate isolated `TMPDIR=/private/tmp/cs22-rel02-temp.eODCjI` run of `owner-file`, `durable-document`, `context-build` and PR `report` passed 39 tests and left `tend-*` directory count **0 before → 0 after**. Its log is `/private/tmp/tend-cs22-rel02-temp-root.log`. `git diff --check` passed before the code commit. The focused one-pass integration set passed 189, skipped 37 Linux cases, failed 0.

## Sweep and strict gates

`wall-clock-deadline-candidates.txt` carries the prior source sweep's 106 `Date.now()`/`performance.now()` deadline hits. It is a candidate inventory, **not** an all-clear classification. The earlier sweep also inspected `Promise.race` with `Bun.sleep`/`setTimeout`; independent short success races in this replay were changed. Deliberate real-time negative, expiry, and integration readiness cases still need a per-case safety classification or event-driven repair, including `worker-machine-enrollment-runtime`, `machine-link`, `remote-contexts`, `remote-machine-supervisor`, `sealed-line`, `context-hosting`, and `walking-skeleton`. The provision-gate real-process cases skipped on macOS, so their behavior needs Linux proof. Only eight changed files received this exact-head 20x repeat; the ticket requires **every** fixed file 20x while the other four complete shards run, and that concurrency was deferred during #293's shards. A clean full suite was not run. The outcome and sweep gates remain open.

## Follow-up sweep

Later local code commits `4a6fa8cfb`, `c25a44ea7`, `53f58e04f`, and `8fec44520` remove the further positive-result deadlines listed above. [deadline-sweep.md](./deadline-sweep.md) classifies all 106 original hits and additional `Promise.race` candidates against those code commits. The 20x capture above predates these later changes and must not be used as their repeatability proof. Their current local gates are type, dependency, diff check and small focused batches; a one-pass all-changed-file run, 20x under competing shards, and Linux process proof are queued.

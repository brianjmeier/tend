# CS-22 replay on current main

The local, unpublished branch `codex/cs22-replay-ux19` replays the CS-22 test and evidence commits onto exact `origin/main@68fcc3c129f0b7e6dad0e98f01a3f7cf1bd3323b` (after provider #381 and UX-19 #382). No production module changes. Main's provider integration had deleted `apps/daemon/src/conversations/pi-rpc-client.test.ts` and `tests/acceptance/conversation.test.ts`, so their obsolete edits were dropped. The existing shared conversation `until` helper and per-test conversation-history scratch cleanup were retained. The 69 test files changed on this branch include the current provider conversation and session tests.

## Current-head checks

With local loopback socket access, the first focused 20× run passed **3,800 / 740 platform skips / 0 fail** across eight files in 35.25 seconds. The second passed **1,120 / 0 fail** across seven files in 48.45 seconds. Captures are `/private/tmp/tend-cs22-current-focused-20x-socket.log` and `/private/tmp/tend-cs22-current-links-20x.log`. The first command without socket access failed 720 socket cases at listener startup; `/private/tmp/tend-cs22-current-focused-20x.log` records that sandbox limitation, not a code result.

```sh
bun test --rerun-each=20 \
  apps/daemon/src/runtime/serial-worker.test.ts \
  apps/relay/worker-home-fence.test.ts \
  apps/relay/worker-machine-enrollment.test.ts \
  apps/daemon/src/machines/provision-gate-seal.test.ts \
  apps/daemon/src/phone/sealed-line.test.ts \
  apps/daemon/src/transport/daemon-channel-client.test.ts \
  apps/daemon/src/conversations/process-groups.test.ts \
  apps/relay/relay.test.ts

bun test --rerun-each=20 \
  apps/relay/worker-machine-enrollment-runtime.test.ts \
  apps/relay/machine-enrollment.test.ts \
  apps/daemon/src/machines/machine-link.test.ts \
  apps/daemon/src/machines/machine-enrollment-client.test.ts \
  apps/daemon/src/phone/home-link.test.ts \
  apps/daemon/src/machines/remote-source-publication-relay.test.ts \
  tooling/verification/fault-harness/reconnect.test.ts
```

`bun run check-types`, `bun run check-deps`, and `git diff --check origin/main...HEAD` passed. Their captures are `/private/tmp/tend-cs22-current-types.log` and `/private/tmp/tend-cs22-current-deps.log`. The diff adds none of `mock.module`, `spyOn`/`mock()`, fake timers, or `toHaveBeenCalled*`.

A second 20× run of the first eight files passed **3,800 / 740 platform skips / 0 fail** while four representative suites were launched concurrently. The context-view companion remained active beyond the focused run and passed **240 / 0 fail**; the core deadline, UI divider, and examples git-status companions passed **140**, **120**, and **60** tests respectively, but completed quickly and did not supply sustained load. Captures: `/private/tmp/tend-cs22-current-loaded-{focus,core,contexts,ui,examples}.log`. The first UI attempt used an obsolete path and matched no tests; the corrected path passed. These companions are not four complete shards.

The three suites involved in provider conflict resolution ran together: `conversation-host.test.ts`, `session-host.test.ts`, and `context-hosting.test.ts`. They finished **512 pass / 1 fail** across 513 tests in 250.76 seconds. The failure was the context-hosting cross-directory queued-reload case exceeding Bun's unchanged 5-second timeout. Full capture: `/private/tmp/tend-cs22-current-conflicts.log`. That case passed alone on exact current main in 4.72 seconds and alone on this branch in 3.88 seconds, with captures `/private/tmp/tend-cs22-current-baseline-cross-directory.log` and `/private/tmp/tend-cs22-current-head-cross-directory.log`. Its body is untouched by CS-22: the only diff in that file removes a 3-second cutoff from the `eventually` helper, which this case does not call. This supports a scheduling-sensitive timeout under load, but does **not** establish a clean combined-run gate or prove the same combined failure on exact current main.

## Open strict acceptance

The earlier REL-02 replay's [strict audit proof](./strict-audit-proof.md) is historical evidence for a different base. On this current main, 15 focused files were repeated 20×, while **all 69 changed test files under four complete competing shards** have not been repeated 20×. The current-head complete changed-file one-pass run has also not been done; the conflict-suites run has a timeout. No test-runner timeout was raised. The sweep's source classification remains in [deadline-sweep.md](./deadline-sweep.md); this replay is ready for review but does not satisfy the ticket's final proof gate.

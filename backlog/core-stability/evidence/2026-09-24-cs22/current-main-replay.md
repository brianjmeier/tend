# CS-22 replay on current main

This initial capture was made on the local, unpublished branch `codex/cs22-replay-ux19` at exact `origin/main@68fcc3c129f0b7e6dad0e98f01a3f7cf1bd3323b` (after provider #381 and UX-19 #382). No production module changes. Main's provider integration had deleted `apps/daemon/src/conversations/pi-rpc-client.test.ts` and `tests/acceptance/conversation.test.ts`, so their obsolete edits were dropped. The existing shared conversation `until` helper and per-test conversation-history scratch cleanup were retained. The 69 test files changed on this branch include the current provider conversation and session tests. Later validation and the next main replay are below.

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

## Strict acceptance at the initial capture

The earlier REL-02 replay's [strict audit proof](./strict-audit-proof.md) is historical evidence for a different base. On this current main, 15 focused files were repeated 20×, while **all 69 changed test files under four complete competing shards** have not been repeated 20×. The current-head complete changed-file one-pass run has also not been done; the conflict-suites run has a timeout. No test-runner timeout was raised. The sweep's source classification remains in [deadline-sweep.md](./deadline-sweep.md); this replay is ready for review but does not satisfy the ticket's final proof gate.

## Accepted validation and next main, 2026-09-25

Brian accepted a **complete changed-file one-pass plus representative 20× stress** as the CS-22 evidence standard. The first one-pass at `23b001299` ran all 69 changed test files with local socket access and no companion load: 1,765 pass, 45 platform skip, one five-second timeout and one resulting unhandled error, 1,811 tests in 485.35 seconds. The failed `context-hosting.test.ts` test was unchanged by CS-22 and passed alone on both this head (2.64 seconds) and exact main (1.84 seconds). Its single body covered both successful reactivation and a separate broken-edit refusal. The follow-up split those claims into independent tests without changing their assertions or Bun's timeout (`783699b54`); the two focused tests passed in 2.21 and 0.97 seconds. Logs: `/private/tmp/tend-cs22-current-all-changed-once.log`, `/private/tmp/tend-cs22-head-same-fingerprint.log`, `/private/tmp/tend-cs22-base-same-fingerprint.log`, and `/private/tmp/tend-cs22-split-focused.log`.

The exact `783699b54` one-pass then passed **1,767 / 45 platform skips / 0 fail** across **1,812 tests in all 69 changed files**, in 486.40 seconds. Log: `/private/tmp/tend-cs22-current-all-changed-split.log`. The earlier representative 20× captures above remain green: 3,800 pass and 740 Mac platform skips across eight files, and 1,120 pass across seven more; the eight-file repeat with companion suites also passed 3,800/740. Native Linux process coverage passed 740/740 in its 20× run. These stress runs precede the test split; the split case was validated in the complete one-pass.

The 14 CS-22 commits then rebased without conflict onto `origin/main@3f3ad6ae5bf2eae497b0971ea80bff1d78c4c16e`, which includes AG-04 #383 and AG-03 #384. The code head before this evidence edit is `f6185dcf01094de1985629a65997b9d0da5f7279`. Six CS-22 modified test files overlap the new main commits. The three context/conversation/session-host suites passed **522/522** together in 207.51 seconds (`/private/tmp/tend-cs22-latest-main-conflicts.log`); the remaining tend-handle/channel/procedures suites passed **150/150** (`/private/tmp/tend-cs22-latest-main-overlap.log`). `bun run check-types`, `bun run check-deps`, and `git diff --check origin/main...HEAD` passed on the rebased head. The branch still changes 69 test files and one test-support helper, with no production module changes.

The complete 69-file one-pass and representative 20× stress were performed before the AG-04/AG-03 rebase, and the six directly overlapping files were retested after it. This is the exact limit of the latest-main proof; it does not claim 20× for every changed file or a second complete one-pass at `3f3ad6ae`.

## Native-only main refresh after #385 and #386

Main advanced again to `f7a80d5fef16fea3ce2ac39493fa80c74ea1bf77`. Its two new commits change only `native/tend-shell/src/desktop/uds.rs` and `native/tend-shell/tests/fault_harness.rs`; neither overlaps a CS-22 path. The 15 existing CS-22 commits replayed without conflict. `git range-diff` matched all 15 commits, and the stable combined patch ID before and after the replay was `aaa93701d6b8140b77c0fed35a7b9b37c1c2073e`. The local code/evidence head before this note is `49158d3ef599b1696f91102c2c938c7653f7a761`.

On that head, representative progress and socket tests passed **141 / one pre-existing skip / 0 fail** across `serial-worker.test.ts`, `relay.test.ts`, and `daemon-channel-client.test.ts` (`/private/tmp/tend-cs22-f7-main-focused.log`). The two split context-hosting cases passed **2 / 0 fail** with all 12 assertions (`/private/tmp/tend-cs22-f7-main-split.log`). `bun run check-types`, `bun run check-deps`, and `git diff --check origin/main...HEAD` passed. The complete 69-file pass and 20× stress remain evidence from main `68fcc3c1`, with six overlapping files retested on `3f3ad6ae`; no complete changed-file run is claimed on `f7a80d5f`.

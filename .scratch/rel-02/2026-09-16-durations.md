# REL-02 — per-file durations, 2026-09-16

Whole tree, `env -u CLAUDECODE bun test --reporter=junit` at `540fff6`
(alpha.31 + one merge), in the Claude Code cloud sandbox: **6,462 tests
across 626 files, 1,051 s wall clock**, Bun 1.3.11, uid 0. Environment
failures (the known root-reads-anything, ssh-fake and packaged-daemon
sets) are the same ones every CS review recorded; they are not this
table's subject. The sandbox is faster than the laptop-beside-a-Tauri-build
runs the ticket cites (2,116 s and 2,563 s) but the ordering is what the
split is read from.

Reproduce: `bun test --reporter=junit --reporter-outfile=.cache/junit.xml`
then `bun run tooling/test-durations.ts .cache/junit.xml --top 30`.

475 files, 1033.7 s of test time; top 30 = 82.0 %

| # | file | s | tests | failed |
|---|---|---|---|---|
| 1 | `apps/daemon/src/contexts/context-hosting.test.ts` | 144.3 | 114 | 0 |
| 2 | `apps/daemon/src/contexts/context-source-journal.test.ts` | 102.0 | 69 | 0 |
| 3 | `apps/daemon/src/contexts/context-source-generation.test.ts` | 86.7 | 68 | 0 |
| 4 | `apps/daemon/src/contexts/context-load.test.ts` | 66.5 | 43 | 0 |
| 5 | `tests/acceptance/worker-context-continuation.test.ts` | 45.5 | 18 | 0 |
| 6 | `apps/daemon/src/transport/daemon-server.test.ts` | 41.1 | 100 | 0 |
| 7 | `apps/relay/relay.test.ts` | 37.8 | 44 | 0 |
| 8 | `apps/daemon/src/machines/remote-hosting.test.ts` | 33.0 | 39 | 0 |
| 9 | `apps/daemon/src/contexts/context-discovery.test.ts` | 27.7 | 59 | 0 |
| 10 | `apps/daemon/src/test-support/human-request-settlement.test.ts` | 24.8 | 17 | 0 |
| 11 | `tooling/benchmarks/mobile-streaming-performance.test.ts` | 23.4 | 6 | 0 |
| 12 | `apps/daemon/src/sessions/session-boards.test.ts` | 22.2 | 34 | 0 |
| 13 | `apps/daemon/src/test-support/walking-skeleton.test.ts` | 18.3 | 23 | 0 |
| 14 | `examples/contexts/brian/lib/worker-desk.test.tsx` | 17.2 | 81 | 0 |
| 15 | `examples/contexts/brian/contexts/prs/lib/worker-desk.test.tsx` | 16.5 | 81 | 0 |
| 16 | `apps/daemon/src/phone/phone-home-sidecar.test.ts` | 15.1 | 3 | 0 |
| 17 | `packages/renderer/src/app/App.test.tsx` | 13.2 | 100 | 0 |
| 18 | `apps/daemon/src/contexts/install-context-types.test.ts` | 11.0 | 9 | 0 |
| 19 | `apps/daemon/src/machines/machine-ssh.test.ts` | 10.8 | 88 | 0 |
| 20 | `apps/relay/machine-enrollment.test.ts` | 10.6 | 10 | 0 |
| 21 | `tooling/build/context-source-bundle.test.ts` | 9.3 | 8 | 0 |
| 22 | `apps/daemon/src/phone/sealed-line.test.ts` | 8.7 | 13 | 0 |
| 23 | `packages/renderer/src/contexts/tend-view-runtime.test.ts` | 8.6 | 13 | 0 |
| 24 | `apps/daemon/src/conversations/pi-rpc-client.test.ts` | 8.3 | 27 | 0 |
| 25 | `tests/acceptance/delivery-coordinator.test.ts` | 7.9 | 5 | 0 |
| 26 | `apps/daemon/src/machines/machine-provisioner-adversarial.test.ts` | 7.8 | 56 | 0 |
| 27 | `apps/daemon/src/conversations/conversation-host.test.ts` | 7.8 | 51 | 0 |
| 28 | `apps/daemon/src/bootstrap/daemon-sidecar.test.ts` | 7.7 | 26 | 0 |
| 29 | `packages/renderer/src/sessions/SessionSurface.test.tsx` | 7.5 | 62 | 0 |
| 30 | `apps/daemon/src/contexts/context-source-build.test.ts` | 6.3 | 12 | 0 |

## Reading

- Four context-source suites (`context-hosting`, `context-source-journal`,
  `context-source-generation`, `context-load`) are 400 s — 39 % of the tree
  — and every one stands up real hosting with real polls and real file trees.
  They are the split's first target: what waits on a poll interval takes the
  interval as an injected `wait`; what proves a bound gets the bound injected.
- `daemon-server` (41 s / 100 tests) and `relay.test.ts` (38 s / 44) wait on
  real deadlines: heartbeat, auth grace, close bounds. Same rule.
- `remote-hosting` 33 s is the 4,096-file bound written to disk twice, plus
  real-tree sync; inject `maximumFiles`.
- `mobile-streaming-performance` (23 s) and `phone-home-sidecar` (15 s, real
  sidecars) belong in `test:gate` with the packaged-daemon gate, not in
  every run.
- The two `worker-desk` copies (17 s each) are the same 81 tests twice —
  WB-07's copied helper; one shard, or one copy.

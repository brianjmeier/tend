# CS-22 wall-clock and real-sleep sweep

This table classifies **all 106 original source hits** in `wall-clock-deadline-candidates.txt`, grouped by file. Positions are from the original inventory and can shift after the fixes. Each entry covers the listed assignment/check pair(s); the two `worker-door-state` assignments are fixture expiry values, not waits. “Fixed” means the test now observes the named state, stream, process or marker without a competing wall-clock cutoff. Bun's existing test timeout is unchanged. These are code changes after the first REL-02 replay proof in `rel02-replay.md`; repeatability proof for them is pending.

| Original candidate file (hits) | Classification and concrete reason |
| --- | --- |
| `apps/relay/worker-door-state.test.ts` (2) | Safe: both `Date.now()+60_000` values are attachment expiry input; the test drives the fake alarm and checks the reconstructed deadline. Neither line bounds a wait. |
| `tooling/benchmarks/mobile-streaming-performance.test.ts` (2) | Fixed: the benchmark setup now observes snapshot, traffic and revision predicates without a two-second cutoff. Its measured frame/download budgets remain separate assertions. |
| `examples/file-authoring/typescript-completion.test.ts` (2) | Fixed: the process-group probe observes the child state without a 2.5-second polling cutoff. |
| `apps/relay/relay.test.ts` (4) | Fixed: departed-home removal and machine-auth gate entry now await their predicates. The refusal socket's two-second timer was also removed; its close/refusal events decide the outcome. |
| `apps/relay/machine-enrollment.test.ts` (2) | Fixed: home/machine connection and departure predicates are observed directly. |
| `tests/acceptance/delivery-coordinator.test.ts` (2) | Fixed: the authored held-submission fixture waits for its release marker without a 15-second self-timeout. |
| `tests/acceptance/conversation.test.ts` (2) | Fixed on the earlier REL-02 replay: `readUntil` read the stream until the expected line or an actual end. The provider integration on current main removed this test file, so the current replay has no such wait. |
| `tests/acceptance/worker-context-continuation.test.ts` (4) | Fixed: both authored operation/setup fixtures wait for their release files; the 15-second self-timeouts are gone. |
| `examples/contexts/delivery-workflow/state.test.ts` (2) | Fixed: the child-persisted marker decides readiness; an exited child fails immediately with stderr. |
| `tests/acceptance/file-authoring.test.ts` (2) | Fixed: post-SIGKILL process-group disappearance is observed, not cut off at four seconds. |
| `tests/acceptance/fixtures/lifecycle/daemon.test.ts` (2) | Fixed: lifecycle event-file observation returns its value or reaches Bun's unchanged test timeout. |
| `apps/relay/worker-machine-enrollment-runtime.test.ts` (2) | Fixed: the real Worker home/machine link status predicates determine readiness. |
| `tooling/verification/packaged-daemon.behavior.test.ts` (2) | Fixed: the native probe waits for its state file; non-`ENOENT` file errors fail immediately. |
| `tooling/verification/fault-harness/cases.test.ts` (2) | Fixed: recovery, dial and child-reap predicates no longer race a five-second helper cutoff. |
| `apps/daemon/src/test-support/walking-skeleton.test.ts` (6) | Fixed: board stream delivery, archive removal and reviewer tool registration each wait for their stream/state event. |
| `tooling/verification/fault-harness/reconnect.test.ts` (2) | Fixed: reconnect/frame state predicates no longer race a five-second helper cutoff. |
| `apps/daemon/src/test-support/human-request-settlement.test.ts` (2) | Fixed: the controlled commit marker decides progress. |
| `apps/daemon/src/test-support/credential-redaction.test.ts` (2) | Fixed: daemon readiness/pending state is observed; an exited daemon fails with stderr. Per-request `AbortSignal.timeout(10_000)` remains the RPC transport's failure behavior, not this polling helper. |
| `apps/daemon/src/machines/remote-source-publication-relay.test.ts` (4) | Fixed: relay pass/pause counts determine progress; the injected pause values are still checked. |
| `apps/daemon/src/machines/machine-provisioner-adversarial.test.ts` (2) | Fixed: lock and live milestone files decide progress; early holder exit fails with stderr. The existing cleanup still kills a holder after a failed assertion. |
| `apps/daemon/src/machines/remote-machine-supervisor.test.ts` (2) | Fixed: the transport predicate decides socket readiness. |
| `apps/daemon/src/phone/sealed-line.test.ts` (9) | Fixed in the earlier CS-22 code commit: real relay connection and pipe removal await link status/count; the fake stream cancellation resolves from `cancel()`. |
| `apps/daemon/src/machines/machine-link.test.ts` (2) | Fixed: machine link connected/failed status predicates decide progress. |
| `apps/daemon/src/machines/remote-contexts.test.ts` (2) | Fixed: retained context state determines the await result. Other 20 ms `draining` races in this file are negative checks that intentionally keep a held gate closed; their assertion can only pass after the wait, and the eventual stop is checked after release. |
| `apps/daemon/src/machines/machine-enrollment-client.test.ts` (2) | Fixed: home and machine link status predicates decide readiness. |
| `apps/daemon/src/phone/home-link.test.ts` (2) | Fixed: connected/failed/departed link status predicates decide readiness; injected heartbeat/redial timers remain independently tested. |
| `apps/daemon/src/phone/phone-gateway-arm.test.ts` (2) | Fixed: the arm reads through the response header boundary without a two-second cutoff. Its separate revoked-stream case now directly checks `reader.read().done`. |
| `apps/daemon/src/phone/phone-home-sidecar.test.ts` (2) | Fixed: assertions retry until observed, and sidecar early exit is checked; the two-second TERM→KILL race in `stopSidecar` is a deliberate cleanup escalation, not an expected result beating a sleep. |
| `apps/daemon/src/conversations/conversation-host.test.ts` (4) | Fixed: transcript and fixture file observation plus compacting stop await their events; the stop's two-second success race is gone. |
| `apps/daemon/src/conversations/conversation-proxy.test.ts` (2) | Fixed: both relay stream reads await data/end; the two eight-second competing timers are gone. |
| `apps/daemon/src/conversations/pi-rpc-client.test.ts` (8) | Fixed on the earlier REL-02 replay: fixture file, late response, drain report and process-group exit were observed. The provider integration on current main removed this test file, so the current replay has no such wait. |
| `packages/tend/src/terminals.test.ts` (2) | Fixed: tmux probe output file decides readiness. |
| `apps/daemon/src/agents/pi-extension.test.ts` (5) | Fixed: tool list, board feed and tool reads are observed as counts/state. |
| `packages/renderer/src/sessions/mobile-conversation-performance.test.tsx` (2) | Fixed: initial snapshot is observed before measurement. |
| `apps/daemon/src/agents/source.test.ts` (2) | Fixed: child PID file decides readiness; the existing SIGTERM/exit assertions remain. |
| `apps/daemon/src/contexts/context-source-build.test.ts` (2) | Fixed: compiler directory observation drives the build/shutdown test. |
| `apps/daemon/src/contexts/context-source-filesystem.test.ts` (2) | Fixed: the child observer runs until the parent writes its stop file after the 100 exchanges. The parent still kills it in `finally`. |
| `apps/daemon/src/transport/daemon-server.test.ts` (2) | Fixed: diagnostic drop count decides progress before the held request is released. |
| `apps/daemon/src/contexts/context-hosting.test.ts` (2) | Fixed: the `eventually` assertion retries until its state fact holds, under Bun's unchanged test timeout. |

## Additional short result races found outside the inventory

`Promise.race` sweep found and fixed positive-result races in `daemon-supervisor` (supervisor-exit callback), `daemon-sidecar` (three expected startup exits and four daemon readiness loops), `context-failure-isolation` (fatal startup exit), `conversation-host` (stop), `phone-gateway-arm` (revoked stream end), `terminal-attachments.pty` (PTY event and child join), and the lifecycle fixture (replacement inspect). The real-socket fault harness's 30-second recovery bound is an **explicit recovery latency assertion** (`RECOVERY_BOUND_MS`), and its optional soak loop deliberately runs for configured minutes. The visual board proof's `busyFor` wall loop deliberately creates frame work; its sample acquisition now awaits a sample. The 60-second remote-source acceptance daemon-health and RPC bounds guard end-to-end process startup/communication and gather child diagnostics on timeout; they are not short success-vs-sleep unit-test races. `daemon-sidecar` and remote-source 8-second TERM→KILL races are cleanup escalation policy. Negative `draining`/held-state races in `remote-contexts`, `remote-hosting`, `context-hosting` and lifecycle fixtures wait briefly only to prove held work has not completed before release; their released completion is awaited separately. These negative checks do not assume the desired completion wins a timer race.

The original 106-hit inventory was a text-search candidate list, not every real-time construct. This classification is source reasoning pending the required all-file 20x under four complete competing shards and Linux process proof. Any failing focused case must be repaired before claiming the suite-wide outcome.

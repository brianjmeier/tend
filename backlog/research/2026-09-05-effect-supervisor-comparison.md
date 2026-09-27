# EFF-01: complete remote-supervisor comparison

2026-09-05. **Recommend adoption of the bounded revision**, subject to independent
final review and ADR/domain integration. The checkpoint implementation did not
earn expansion; one independent-review-directed revision did remove substantial
bespoke coordination while preserving actual resource cleanup. Adoption does not
mean the broader daemon migration is complete. Finish the inventoried EFF-02–05
owners rather than retain permanent mixed orchestration.

## Compared artifacts and decision history

- Original plain supervisor: `66d01898^` (`5a2d6a35`), deliberately extracted into
  a temporary comparison fixture. No deleted application machinery was restored.
- Checkpoint Effect candidate: `66d01898`, including its Deferred/Promise bridge,
  queue, timer fiber, interruption adapter and public entry/exit adapters.
- Bounded revision: the source accompanying this report. The report includes a
  source digest and the reproduction script freezes that file before measuring.
- Same neighboring code and fixtures throughout. The temporary Effect import
  uses **the exact `import.meta.resolve("effect")` result** so it shares the
  production ESM module. Importing the package directory can select its CJS face
  and duplicate the runtime; preliminary frozen-copy memory numbers using that
  path were discarded.
- Initial runtime observed: Bun **1.3.2** (`b131639c`), macOS arm64, Effect **3.19.4**.
  These measurements are not a packaged Bun 1.3.5 or Linux evidence lane.
- No installed configuration, remote host or package installation was used.
  Resource tests bind only isolated temporary Unix sockets and spawn test children.

The first candidate retained action/current/pending attempt bookkeeping, allocated
a Deferred and detached Promise waiter even for automatic streams, and required
two explicit scheduler yields. Its localized Queue/timer gains did not justify
expansion. Independent Astra Medium review requested one bounded revision rather
than treating those avoidable choices as inherent Effect limitations. It also
identified a correctness regression: ignoring the Exit from `Fiber.interrupt`
could report clean shutdown after the lifecycle had unexpectedly failed.

The revision removes internal result waiters, the action/current/pending attempt
state machine, the dual scheduler yields and the detached timer-interruption
fiber. Only public requests have a Promise. An explicit-request queue races the
scoped backoff and discards stale request identities. Synchronous notification is
retained only for the foreign injected wait and stream adapters because their
existing contract requires it. The production timer is interrupted by its scope.
A public Promise settlement boundary preserves immediate-connect ordering.

The reviewer-identified shutdown error now fails before the fix and passes after
it. Lead review found a second admission edge case: a terminated owner could
accept another connect into a shut queue and strand it. A focused red/green test
now proves lifecycle termination closes admission. These are part of the same
bounded revision, not a daemon-wide rewrite.

## Behavior and real resource proof

The suite covers shared first contact, provisioning until prepared publication,
unavailable versus fatal failures, immediate/held-backoff explicit connect, exact
backoff progression, three pre-open failures/redeploy/reset, permanent cleanup
parking, synchronous shutdown admission, shared joined stop, late publication
fences, cleanup error precedence, joining an automatic deployment, and avoiding
a duplicate retry from a consumed explicit request.

Resource assertions go beyond checking an AbortSignal:

1. A real Bun child announces readiness, handles SIGTERM, waits 20ms and exits.
   The reader wires abort to `child.kill()` and awaits actual `child.exited`.
   Supervisor stop returns after observed exit, not merely a kill request.
2. The real `createDaemonChannelClient` starts asynchronous ReadableStream body
   cancellation on a protocol refusal. A held cancellation prevents supervisor
   stop from resolving; releasing it completes cancellation exactly once.
3. The real channel client completes a hello/status handshake over a local Unix
   socket. Stopping the supervisor aborts the fetch and cancels the server stream.
   The fixture then stops the server and removes its socket/directory. A bounded
   I/O wait uses actual timer turns; microtask-only polling was corrected.
4. An uncooperative reader and admitted deployment remain joined until they
   actually settle, while callers are released and late adoption is fenced.

The original passed all **20 shared behavior/resource scenarios** before the
additional terminated-admission regression. The revised candidate passes all
**21 scenarios**. The checkpoint fails the new unexpected-fiber-failure assertion.
The original also strands its admitted connect when its snapshot owner itself
throws; the shared test observes stop's rejection directly rather than waiting
on that broken Promise. The revision releases it and closes further admission.
This is an explicit failure-path correction, not a silent change to retry policy.

Neither implementation can abort deployment through an interface that has no
AbortSignal. Deployment process cancellation remains its provisioner/gateway
owner's responsibility. Neither adds a new cleanup deadline. The existing outer
five-second daemon shutdown bound is an **unclean process-exit bound**, not proof
that every owner drained. Real SSH/provisioner subprocess behavior remains its
existing owner suite's concern, not an accomplishment of this stream proof.

## Complete ownership comparison

| Responsibility | Original | Checkpoint | Bounded revision |
| --- | --- | --- | --- |
| Public completion | Promise plus settled guard | Deferred plus custom Promise waiter | One native Promise per actual public request |
| Automatic attempts | Allocate internal attempt Promise | Allocate Deferred and Promise waiter | No result object or waiter |
| Wake/retry | Stored wake resolver and abortable timer | Queue plus manual timer interrupt fiber | Capacity-one request queue races scoped wait; stale identities filtered |
| Lifecycle state | action, current/pending attempts and wake state | Same state plus Effect adapters | One outstanding public request, deployment-admission flag and domain facts |
| Resource cancellation | Explicit abort and await | Abort-and-join Effect.async adapter | Same necessary foreign adapter; fiber cannot complete before drain |
| Unexpected failure | Rejected lifecycle Promise | Exit silently ignored at stop | Non-interruption failure propagated, admission closed |
| Caller ordering | Native async continuations | yieldNow plus Promise.resolve | Public Promise delivery boundary; no internal scheduler compensation |
| Runtime boundary | Promise owner | Global factory/start/stop entry functions | Factory/start/stop only; no runtime per connect or SDK operation |

The revision is 293 lines versus 339 original and 311 checkpoint, including all
its runtime/foreign adapters. Line count is supporting evidence, not the decision:
queue races and fiber joining replace real wake/timer/result coordination. Domain
facts deliberately remain explicit: adopted identity, observed failure, cleanup
parking and redeploy threshold. Effect should not infer them.

The scoped abort-and-join adapter remains essential. A future one-runtime EFF-02
integration can relocate/reuse it but cannot discard the foreign resource
contract. The source still creates its lifecycle at its existing factory boundary;
there is no claim that bootstrap already supplies the final daemon hierarchy.

## Matched measurement protocol and limits

Seven pairs run sequentially in fresh Bun processes, alternating order. Each
runs the **same lifecycle fixture only** (test-name selection), avoiding unrelated
test warmup differences. Separate full behavior suites remain required and passed.
There are 300 create/connect/reconnect/stop cycles per run: three pre-open failures,
a redeployment, a held reader and joined stop. Every run requires exactly
**600 deployments, 1,200 stream attempts and zero remaining readers**.
Injected waits settle immediately, isolating coordination from network/backoff
latency; separate behavior tests pin the delays and cancellation semantics.

One healthy idle stream then spans three one-second CPU windows. The third window
is steady idle; all three are retained to expose post-churn GC/JIT work. No idle
retry or extra stream is allowed. GC runs before churn, before idle and after
final stop. Heap/RSS deltas compare pre-churn with final GC. RSS includes allocator
and JIT pages and is **not a leak count**; process-wide CPU includes runtime work.
The shared baseline already imports Effect through existing modules, so this is
not a dependency-removal cold-start or bundle benchmark.

The assessment accepts sub-millisecond p95 local transition overhead in isolation
only if ownership actually simplifies, correctness holds, readers drain and idle
does not spin. It does not impose a retrofitted speedup requirement. The revision
is slower under synthetic churn; adoption is a lifecycle-maintainability decision,
not a performance claim. Native/remote/network measurements and a long soak are
still required in their respective delivery lanes.

This host was not isolated: Fable and lead verification also ran during parts of
the investigation. The final 300-cycle matrix ran without a concurrent performance
suite. Treat small timing differences as process-local observations, not a product
latency guarantee. CPU, heap and resource counts are more useful here than a single
wall-clock result. The bounded tenfold resource probe is corroboration, not a soak.

### Retained Bun 1.3.2 matched results

Medians of seven runs (milliseconds unless marked MiB):

| Metric | Original | Revision |
| --- | ---: | ---: |
| 300-cycle wall time | 10.6757 | 65.1845 |
| 300-cycle process CPU | 30.3600 | 220.2150 |
| Reconnect p95 | 0.0527 | 0.3897 |
| Stop p95 | 0.0061 | 0.0671 |
| Third idle-window CPU / 1s | 2.5860 | 2.7320 |
| Retained heap delta, MiB | 0.5790 | 3.0329 |
| RSS delta, MiB | 14.7812 | 50.8750 |

The revision spends approximately 0.63ms additional process CPU per synthetic
cycle (deploy, three failures, redeploy, reader and stop). Its median reconnect
p95 remains below 0.4ms and stop p95 below 0.07ms. Steady idle CPU overlaps the
original range, with one reader and no extra stream attempt. This is acceptable
for per-machine supervision given the demonstrated ownership simplification;
it is not an endorsement of adding Effect wrappers around pure data operations.

Raw per-run values; CPU windows are user+system time, and the three idle values
are consecutive one-second windows. Every row has 300 cycles, 600 deployments,
1,200 stream attempts and zero final readers.

| Impl/run | Active wall | Active CPU | Reconnect p95 | Stop p95 | Idle CPU 1 / 2 / 3 | Heap Δ MiB | RSS Δ MiB |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| original/1 | 10.875 | 30.612 | 0.0537 | 0.0065 | 4.521 / 2.437 / 2.972 | 0.575 | 14.781 |
| revision/1 | 65.358 | 220.215 | 0.4226 | 0.0715 | 49.834 / 3.723 / 2.345 | 3.012 | 53.016 |
| revision/2 | 68.989 | 232.005 | 0.4413 | 0.0766 | 49.286 / 4.331 / 3.526 | 3.040 | 51.766 |
| original/2 | 9.955 | 29.394 | 0.0444 | 0.0060 | 4.927 / 2.698 / 2.830 | 0.576 | 16.141 |
| original/3 | 10.676 | 30.545 | 0.0527 | 0.0059 | 4.772 / 2.987 / 2.967 | 0.590 | 13.797 |
| revision/3 | 64.111 | 219.618 | 0.3834 | 0.0673 | 50.206 / 1.847 / 2.732 | 3.038 | 49.031 |
| revision/4 | 66.384 | 226.160 | 0.3897 | 0.0660 | 47.448 / 3.737 / 2.823 | 3.025 | 51.625 |
| original/4 | 10.597 | 29.479 | 0.0488 | 0.0057 | 3.292 / 1.308 / 1.872 | 0.580 | 13.141 |
| original/5 | 11.568 | 30.499 | 0.0581 | 0.0065 | 2.935 / 2.524 / 2.586 | 0.578 | 15.016 |
| revision/5 | 61.888 | 211.328 | 0.3534 | 0.0671 | 56.748 / 4.220 / 3.232 | 3.136 | 48.516 |
| revision/6 | 63.897 | 220.481 | 0.3812 | 0.0607 | 42.494 / 3.406 / 1.676 | 3.033 | 50.875 |
| original/6 | 10.939 | 30.329 | 0.0470 | 0.0062 | 5.242 / 1.944 / 1.156 | 0.579 | 14.875 |
| original/7 | 10.221 | 30.360 | 0.0532 | 0.0061 | 6.279 / 2.485 / 0.912 | 0.579 | 13.016 |
| revision/7 | 65.184 | 219.701 | 0.4092 | 0.0650 | 51.412 / 1.241 / 1.254 | 2.795 | 50.859 |

Final source SHA-256: `bc3319d234a69cd2accfc7d9d93c07641dda67008c8deaf4a38f25603dab4c13`.

### Retained Bun 1.3.2 tenfold resource probe

One additional matched pair at 3,000 cycles (6,000 deployments, 12,000 stream
attempts, zero final readers in each):

| Implementation | Wall ms | CPU ms | Reconnect p95 ms | Stop p95 ms | Heap Δ MiB | RSS Δ MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| original | 59.685 | 146.696 | 0.0295 | 0.0034 | 0.702 | 52.656 |
| revision | 350.187 | 944.866 | 0.1496 | 0.0284 | 3.281 | 80.719 |

Revised retained heap is about 3.28MiB versus 3.03MiB after 300 cycles, despite
tenfold churn. The original likewise grows from about 0.58MiB to 0.70MiB.
Both processes retain more RSS at the higher high-water mark. This supports a
bounded observed runtime/JIT/allocator cost rather than linear retained reader
or heap growth over this sample. It does not establish a long-soak leak guarantee.
The final probe ran after the adjacent suite completed, using the same resolved
ESM entry and isolated lifecycle test as the final matrix.



## Production-runtime repeat: Bun 1.3.5

Completed 2026-09-05T07:53:37+00:00, using `/opt/homebrew/bin/bun` **1.3.5**, the PTY-capable
runtime used for the packaged sidecar. The lead explicitly cleared the machine
after adjacent build, test and live Pi processes exited. Same seven alternating
matched pairs, same isolated lifecycle fixture, same 300-cycle settings and
same exact ESM import resolution; only runtime path and output directory changed.
The Bun 1.3.2 evidence above is retained, not overwritten. Source digest remains
`bc3319d234a69cd2accfc7d9d93c07641dda67008c8deaf4a38f25603dab4c13`.

Medians of seven runs (milliseconds unless marked MiB):

| Metric | Original | Revision |
| --- | ---: | ---: |
| 300-cycle wall time | 8.7830 | 57.4627 |
| 300-cycle process CPU | 28.0990 | 201.4230 |
| Reconnect p95 | 0.0424 | 0.3541 |
| Stop p95 | 0.0051 | 0.0573 |
| Third idle-window CPU / 1s | 4.4870 | 5.6060 |
| Retained heap delta, MiB | 0.5547 | 3.0274 |
| RSS delta, MiB | 15.7031 | 52.5625 |

Raw per-run values (three one-second CPU windows shown separately):

| Run | Wall ms | CPU ms | Reconnect p95 | Stop p95 | Idle CPU ms, windows 1/2/3 | Heap Δ MiB | RSS Δ MiB |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| original/1 | 8.783 | 27.784 | 0.0433 | 0.0044 | 10.909 / 4.575 / 3.851 | 0.366 | 18.172 |
| revision/1 | 57.463 | 201.089 | 0.3722 | 0.0581 | 62.359 / 6.685 / 5.151 | 2.761 | 51.469 |
| revision/2 | 59.534 | 206.964 | 0.3737 | 0.0620 | 55.895 / 5.922 / 5.759 | 3.027 | 52.562 |
| original/2 | 8.924 | 28.284 | 0.0424 | 0.0049 | 7.919 / 4.606 / 4.735 | 0.543 | 17.766 |
| original/3 | 8.711 | 28.099 | 0.0420 | 0.0052 | 10.279 / 5.495 / 4.100 | 0.565 | 15.641 |
| revision/3 | 57.026 | 201.391 | 0.3541 | 0.0556 | 58.955 / 6.878 / 6.306 | 3.063 | 54.281 |
| revision/4 | 56.204 | 196.279 | 0.3391 | 0.0516 | 64.174 / 5.454 / 5.838 | 3.060 | 49.609 |
| original/4 | 9.771 | 30.534 | 0.0477 | 0.0054 | 8.764 / 4.180 / 4.909 | 0.559 | 15.594 |
| original/5 | 8.154 | 25.995 | 0.0384 | 0.0046 | 10.289 / 4.612 / 4.487 | 0.555 | 15.922 |
| revision/5 | 59.288 | 206.019 | 0.3485 | 0.0573 | 56.951 / 4.822 / 3.038 | 3.027 | 50.547 |
| revision/6 | 58.008 | 203.049 | 0.3625 | 0.0579 | 56.441 / 5.865 / 3.423 | 3.043 | 54.016 |
| original/6 | 9.453 | 29.739 | 0.0478 | 0.0052 | 8.073 / 4.611 / 4.492 | 0.569 | 15.547 |
| original/7 | 8.482 | 26.664 | 0.0409 | 0.0051 | 10.574 / 5.444 / 3.910 | 0.534 | 15.703 |
| revision/7 | 56.516 | 201.423 | 0.3448 | 0.0563 | 62.676 / 6.334 / 5.606 | 3.019 | 53.938 |

Same tenfold probe, one matched pair at 3,000 cycles:

| Implementation | Wall ms | CPU ms | Reconnect p95 ms | Stop p95 ms | Heap Δ MiB | RSS Δ MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| original | 45.628 | 159.489 | 0.0231 | 0.0030 | 0.739 | 64.859 |
| revision | 297.615 | 907.180 | 0.1209 | 0.0203 | 3.301 | 83.625 |

All fourteen 300-cycle runs observed exactly 600 deployments, 1,200 stream
attempts and zero final readers. Both tenfold runs observed 6,000 deployments,
12,000 stream attempts and zero final readers. Healthy idle retained exactly one
stream without retries throughout. No test was skipped after failure.

The adoption recommendation is unchanged, with the costs made explicit. On
1.3.5 the revision still spends roughly 7.2× original process CPU under synthetic
churn (about 0.578ms additional CPU per cycle), while median reconnect p95 is
0.354ms and stop p95 is 0.057ms. Compared with 1.3.2, both implementations have
lower measured churn latency; this is an observed repeat, not a controlled claim
that the runtime upgrade caused the difference. The revised idle median is now
higher: 5.606ms CPU per second versus 4.487ms, with overlapping ranges
(revision 3.038–6.306ms, original 3.851–4.909ms). That does not support idle
equivalence, but the exact stream counts show no retry spin.

The revised retained heap delta is 3.027MiB at 300 cycles and 3.301MiB at 3,000
cycles; original is 0.555MiB and 0.739MiB. Revised RSS rises from 52.562MiB to
83.625MiB, so allocator/JIT high-water costs remain material. These bounded
measurements support observed drain and non-linear heap retention over tenfold
churn; they do not establish a long-soak guarantee. The lifecycle simplification
and real cleanup proofs still justify this bounded per-machine adoption.

Reproduction: use the script below with both `bun` subprocess commands replaced
by `/opt/homebrew/bin/bun` and the output directory changed to
`/tmp/tend-eff01-bun135`; fixture logic and selection stay unchanged. The raw
matrix and probe are retained there as `results.json` and `resource-probe.json`.

## Owner inventory and closure scope

Paths below are relative to `apps/daemon/src/`. This consolidates the runtime
research inventory with a source search for timers, spawn, abort, subscriptions,
Promise coordination and stop/drain entry points. Pure domain/codec functions
inside a listed file remain plain TypeScript regardless of the decision.

| Owner and foreign boundary | Existing responsibility / closure requirement |
| --- | --- |
| `bootstrap/{daemon-sidecar,daemon-sidecar-lifecycle,daemon-boot,daemon-lock,daemon-supervisor,boot-revive}` | Startup, rollback, file/endpoint custody, signal admission, parent watcher and revive scheduling. Keep dependent drain before writer shutdown; bounded unclean exit remains explicit. |
| `contexts/{context-discovery-worker-client,context-discovery,context-build}` and `runtime/disposable-subprocess` | Compiler/discovery subprocess, temp directory and build deadline. Preserve spawn/kill/observed exit and cleanup ordering; integrate the actual resource scopes under the daemon runtime. |
| `contexts/{context-activation,managed-work,loop-host,context-hosting,context-pin}` | Activation admission, synchronous authored start/retirement, loop cadence/backoff, exactly-once bounded teardown, watcher/build tasks and retained old drains. Public async APIs unchanged. |
| `machines/{remote-machine-supervisor,remote-contexts,remote-context-ownership,remote-hosting,remote-ownership,remote-routing}` | Stream convergence, request/sync/activation ownership, generation and receipt fences, cancellation and durable ownership draining. Supervisor proof does not migrate the coordinator. |
| `machines/{machine-ssh,machine-provisioner,provision-lock-lease,provision-lock-holder,provision-lock-runner,provision-transition-runner,provision-activation,machine-endpoint-ledger}` and persistent provision/custody helpers | SSH processes, tunnel/forward pool, locks, leases, staged deployment and ledger writes. Preserve process identity, bounded kill/reap, unknown-custody parking, primary cleanup errors and explicit phase order. |
| `machines/{machine-files,remote-state-migration,remote-maintenance-bootstrap-ssh,remote-user-service,remote-user-service-upgrade}` | Transfer lease timers and subprocess/file/service maintenance orchestration. Maintenance entry points retain their own bounded lifetimes; never fold one-off remote utilities into daemon restart policy. |
| `sessions/{terminal-runtime,session-host,tend-handle}` | Pending terminal spawn, durable acceptance, orphan retirement, action/handle cancellation and lifecycle hook deadlines. Preserve custody before/after commit and retirement ordering. |
| `conversations/{conversation-host,conversation-stream,conversation-state,pi-rpc-client}` | Pi child, command settlement/timeouts, turn ownership, subscribers, coalescing and epochs; real process exit remains the resource proof. |
| `sessions/{session-mail,terminal-attachments,board-presence,inbox}` | Mail waiters, device lease/PTY child, heartbeats/reapers and subscriptions. Preserve cancellation, scope, slow readers and lease expiry. |
| `transport/{daemon-server,daemon-channel-client,answer-frames,attachment-routes}` | HTTP request budgets/admission, accepted response readers, RPC cancellation and framed stream forwarding. Promise/fetch/ReadableStream contracts require explicit abort/cancel and drain. |
| `phone/{phone-gateway,sealed-door,seal-client,device-sessions,relay-link,home-link-timers,phone-app}` | HTTP/WebSocket hosts, request maps, device leases, relay dial/heartbeat/retry and streamed assets. Native Rust connection code is outside this runtime choice. |
| `state/{durable-document,state-writer,owner-file,snapshot-merge,daemon-snapshot-projections}` | Serialized durable writes, filesystem locks, post-commit publication and subscription release. No storage engine or durability-policy change. Synchronous projection stays ordinary TypeScript. |
| `runtime/{map-concurrent,backoff-schedules}` | Bounded task admission and pure delay policies. Preserve failed-visit semantics and pure delay steps; remove transitional adapters once runtime callers are integrated. |
| `agents/pi-extension` | Runs in the external Pi host: request abort/retry, bindings and subscriptions. Explicitly excluded from daemon runtime expansion; authoring/program interface remains ordinary TS. |

Current production Effect import inventory is **five files including the
candidate**: `machines/remote-machine-supervisor`, `machines/machine-failures`,
`runtime/backoff-schedules`, `runtime/disposable-subprocess`, and
`contexts/context-discovery-worker-client`. `scheduleFrom` still has only test
callers; both supervisors use the synchronous backoff face. There is no existing
common runtime in bootstrap to which the candidate is attached.

## Required lead integration and remaining work

1. Record adoption and these tradeoffs in a runtime ADR, amend
   `docs/rebuild-plan.md`/`docs/architecture.md`, and record the evidence in D-02,
   EFF-01 and the spec. The existing ownership ADR's authority/durability laws
   remain unchanged. No new SDK verb or authored Effect API is introduced.
2. EFF-02: create the one daemon runtime and integrate bootstrap/supervision plus
   existing discovery subprocess scopes. Prove startup rollback, synchronous
   admission closure, writer-last draining and real process cleanup. Reuse the
   supervisor lifetime, not another coordination wrapper.
3. EFF-03: activation, loop and managed work with synchronous start/retirement,
   exactly-once bounded teardown and plain authoring APIs.
4. EFF-04: deliver the four remote, terminal/session, conversation, and wait/
   attachment/stream groups as reviewable owner slices. Include provisioner/SSH
   boundaries explicitly; this supervisor proof does not complete them.
5. EFF-05: audit every inventory row, durable writer and phone owners included;
   remove transitional adapters and the unused Schedule face unless real callers
   replace the synchronous face. No permanent mixed orchestration or experiment
   toggle. Run full integrated and relevant platform checks.

Retain only the revised supervisor in production after final review. The original
and checkpoint remain Git evidence, never alternate production paths. Independent
final review, Claude `/simplify`, ADR/domain edits and broader runtime integration
belong to the lead; EFF-01 is not administratively closed by this report alone.

## Verification and reproduction

- Bun 1.3.2 candidate supervisor: **22 pass, 168 assertions** (including a
  production `Effect.sleep` connect/stop smoke test without an injected wait).
- Bun 1.3.2 supervisor + daemon-channel-client + remote-contexts: **109 pass,
  570 assertions** (before the subsequent local-ID prerequisite follow-up). The initial sandbox denied a temporary Unix socket listen;
  the run with local socket permission passed. No product test failure was waived.
- Final Bun 1.3.5 supervisor + remote-contexts + remote-ownership + snapshot-merge
  + remote-routing: **172 pass, 834 assertions**. Context-hosting separately:
  **89 pass, 560 assertions**. These include the local-ID prerequisite follow-up.
- `bun run check-types:core`: pass. `bun run check-deps`: pass (307 modules).
  `git diff --check`: pass.
- Checkpoint unexpected-lifecycle regression: demonstrated red (stop reports
  undefined instead of the exact failure). Revised source: green. Admission
  regression: demonstrated red (stranded) then green (settled).

Full-suite/native/build results reported by the lead are separate; this assignment
only claims the commands above. The expanded tests mostly characterize existing
behavior; the two lifecycle failure-path changes have explicit red/green evidence.

Run the following from the repository root with Python 3 and Bun already installed.
It makes `/tmp/tend-eff01`, freezes both source files and the same test fixture,
resolves the production Effect entry exactly, retains every log and raw JSON, and
runs the isolated lifecycle measurement. It does not mutate tracked source.
Full behavior/resource verification additionally needs local Unix socket permission.
For the tenfold probe set `TEND_SUPERVISOR_CYCLES=3000`; every other fixture rule
is unchanged. The final source digest guards which uncommitted candidate was run;
replace that identification with the reviewed commit once the lead integrates it.

```python
import pathlib,re,subprocess,json,os,statistics
root=pathlib.Path.cwd(); base=root/'apps/daemon/src/machines'; out=pathlib.Path('/tmp/tend-eff01'); out.mkdir(exist_ok=True)
def rewrite(text):
 return re.sub(r'from "(\.[^"]+)"',lambda m:'from "'+str((base/m[1]).resolve())+'"',text)
original=subprocess.check_output(['git','show','66d01898^:apps/daemon/src/machines/remote-machine-supervisor.ts'],text=True)
(out/'original.ts').write_text(rewrite(original))
effect=(base/'remote-machine-supervisor.ts').read_text()
effect_module=subprocess.check_output(['bun','-e','console.log(import.meta.resolve("effect"))'],text=True).strip()
(out/'revision.ts').write_text(rewrite(effect).replace('from "effect"','from "'+effect_module+'"'))
test=(base/'remote-machine-supervisor.test.ts').read_text()
for name in ['original','revision']:
 (out/f'{name}.test.ts').write_text(rewrite(test).replace(str(base/'remote-machine-supervisor')+'"',str(out/name)+'"'))
rows=[]
for i in range(7):
 for name in (['original','revision'] if i%2==0 else ['revision','original']):
  path=out/f'{name}.test.ts'
  result=subprocess.run(['bun','test',str(path),'--test-name-pattern','repeated reconnect and stop'],env={**os.environ,'TEND_SUPERVISOR_COMPARE':'1'},capture_output=True,text=True)
  (out/f'{name}-{i}.log').write_text(result.stdout+result.stderr)
  if result.returncode: raise RuntimeError(result.stdout+result.stderr)
  data=json.loads(next(line for line in result.stdout.splitlines() if line.startswith('{"cycles"')))
  rows.append(dict(implementation=name,run=i,**data))
(out/'results.json').write_text(json.dumps(rows,indent=2))
for name in ['original','revision']:
 rs=[r for r in rows if r['implementation']==name]
 values={k:[r[k] for r in rs] for k in ['activeMs','stopP95Ms','reconnectP95Ms']}
 values['activeCpuMs']=[sum(r['activeCpu'].values())/1000 for r in rs]
 values['idleCpuMs']=[sum(r['idleCpu'].values())/1000 for r in rs]
 values['heapDeltaMB']=[(r['memory']['heapUsed']-r['memoryBeforeChurn']['heapUsed'])/1024**2 for r in rs]
 values['rssDeltaMB']=[(r['memory']['rss']-r['memoryBeforeChurn']['rss'])/1024**2 for r in rs]
 print(name,json.dumps({k:dict(median=statistics.median(v),min=min(v),max=max(v)) for k,v in values.items()}))
```

2026-09-09: superseded — the `TEND_SUPERVISOR_COMPARE` measurement mode was removed from `remote-machine-supervisor.test.ts` (which keeps only its deterministic lifecycle assertions), and the reproduction path now lives in `tooling/verification/runtime-resources.ts`.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*

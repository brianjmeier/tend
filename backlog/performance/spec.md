# Performance engineering: benchmarks, load and stress testing

Brian's direction, 2026-09-05: Tend should feel snappy throughout. This is a
proactive audit request, not a report of a current slowdown.

Brian subsequently specified a proper benchmark/stress/load-test project that
surfaces issues and improvements. This is an ongoing engineering capability,
not a one-off audit. Its deliverable is a repeatable suite, useful evidence and
a process that feeds actionable findings back into the backlog.

Source: [Evaluate Tend tech stack](thread://01a06f96-aab1-77a0-b026-b05ba0b27edc?hostId=local),
read on 2026-09-05. That evaluation inspected architecture and selected source;
it did not benchmark the running app. This refinement also inspected source,
not live performance. No measured bottleneck or migration decision exists yet.

## Recommended priority

Brian's sweep decision: deliver the complete performance project after the
retained feature backlog. Maintain basic responsiveness, bounded resources and
targeted regression checks throughout feature development. Start the final phase
with one end-to-end benchmark and useful report, then expand into load, stress
and endurance testing to surface improvements in the completed experience.

The [Effect runtime project](../effect-runtime/spec.md) is now an agreed
architecture direction with a first-slice decision gate. This supersedes any
reading of the earlier stack evaluation as indefinitely retaining today's
partial Effect use. Its goal is consistent lifecycle ownership; this suite
supplies performance/resource evidence without promising a speed improvement.

| Candidate | Recommendation | Evidence that would justify further work |
| --- | --- | --- |
| Benchmark/load/stress project | First performance investment; build and maintain a repeatable suite | Establish end-to-end timing, resource use and capacity under representative and adverse conditions, then open targeted fixes for observed failures. |
| JSON persistence → SQLite | Best conditional infrastructure candidate; investigate growth before migrating | Durable-write queueing, serialization or disk commits materially contribute to missed interaction budgets at plausible usage levels. |
| Tauri → Electron | Defer migration; revisit within browser-sheet feasibility if needed | A reproduced platform-webview limitation prevents the required browser experience or acceptable responsiveness after narrower fixes. |
| Bun → Node | Defer migration | A current runtime-specific limitation dominates measured stalls, memory growth or maintenance cost; a comparable prototype demonstrates an improvement including author-code compilation. |
| Custom connectivity → Tailscale | Separate product/maintenance decision | A chosen audience accepts the setup tradeoff and the change actually removes enough owned infrastructure; latency improvement requires its own measurements. |
| React / TypeScript / daemon replacement | No candidate migration from present evidence | A demonstrated limitation that targeted work cannot resolve. The current composition and lifecycle requirements still fit these boundaries. |
| Effect runtime adoption | Preferred direction: consistent daemon orchestration, gated by EFF-01 | Complete-owner conversion must simplify ownership, preserve behavior and demonstrate acceptable overhead; failure selects complete removal. |

## What to measure

Measure human-visible interactions, not only isolated function throughput:

- Type while agents stream; pan, zoom and drag the board; scroll a long
  conversation; open and switch warm sessions without losing position or drafts.
- Repeat those interactions with multiple active sessions and substantial
  retained state. Include realistic tool output and authored context views.
- Separate cold startup, warm navigation, reconnect and configuration activation.
  Measure local and remote paths separately, including mobile when a supported
  isolated fixture/device is available. Never label a desktop browser result
  as a native desktop or phone result.
- Track CPU, memory and retained resources during repeated open/close cycles
  and sustained activity, not just a fresh launch. Include idle background work.
- Run the full baseline after session-sheet delivery and include board + code/browser coexistence. Earlier narrow probes do not start the full performance project.

Attribute delays across input → local feedback → request/transport → daemon
queue/work → durable commit → publication → rendering. Model generation,
remote provisioning and network latency are separate contributors; a model's
slow response is not evidence that React or the database is slow. Honest pending
feedback can be immediate without pretending a durable operation has committed.

Record distributions (including p50/p95 and frame-time spikes), workload sizes,
hardware, build/runtime versions, run counts and cold/warm conditions. Distinguish
representative daily use from deliberately exaggerated stress fixtures.
Use a release-like build on the actual surface for final timing; profiling adds
overhead and is for attribution. Start with a small end-to-end fixture and grow
it into reusable workload drivers, report generation and regression comparisons.
Keep this focused on testing Tend; a production telemetry service is not required.

Proposed starting targets to calibrate, not existing guarantees: local input
feedback within 50 ms at p95, warm session switching within 100 ms at p95, and
board gestures without recurring missed display frames (16.7 ms per frame at
60 Hz). Agree suitable hardware/workloads and adjust explicitly after the
baseline. Startup, remote activation and reconnection need separate targets.

## Test program

### Shared foundation with telemetry

The [technical telemetry project](../telemetry/spec.md) observes latency, errors,
resources and lifecycle behavior during real use. Reuse its operation names,
timings and outcome definitions when this later project starts; telemetry does
not wait for PERF-01. Keep independent input-to-visible-result probes so the suite can
verify instrumentation rather than merely agree with its own counters.

Normal and benchmark capture may use different sampling/detail levels; record
the mode and measure overhead. Load/stress/soak scenarios must also test disabled,
normal and diagnostic capture and an unavailable sink. Translate real diagnostic
findings into synthetic reproductions and route both projects through PERF-05.
The complete telemetry project is not a prerequisite for the first benchmark.

| Suite | Question it answers | Required scenarios |
| --- | --- | --- |
| Benchmarks | How fast is a known interaction under controlled conditions? | Input-to-paint, warm session switching, board gestures, transcript scrolling, cold startup, configuration activation and reconnect. |
| Load tests | Does normal user interaction remain responsive at expected concurrency and data size? | Multiple streaming sessions, tool output, board edits, authored draws/actions, drafts, attached clients and durable writes while the human keeps interacting. |
| Stress tests | Where does useful capacity end, how does Tend fail, and does it recover? | Ramp concurrency, event rate, payload size and retained state separately, then combine realistic pressures; identify the first budget violation and behavior beyond it. |
| Soak tests | Does Tend degrade during a long working session? | Sustained streams and repeated open/close, spawn/exit, configuration reload and reconnect cycles; track retained memory, queues, listeners, processes and file descriptors where measurable. |
| Recovery tests | Does overload or interruption preserve correctness? | Slow readers, transport disconnects and controlled daemon/child restarts; verify resynchronization, accepted durable state, pending requests, drafts and resource cleanup. |

### Harness and workloads

Use deterministic synthetic agent/protocol fixtures and authored test contexts
to drive the real daemon, transport and renderer paths. Synthetic sources control
event cadence and payloads without paid model calls or third-party API variance.
Keep a small representative real-adapter integration lane to check that fixtures
have not hidden important behavior; report it separately.

Separate a headless daemon runner for load generation from human-interaction
probes in the actual supported UI. Headless throughput alone cannot establish
that the application feels snappy. Cover default and authored views. Workloads
must declare session count, active concurrency, history length, board size,
payload/event rate, client count, duration and seed. Start with one representative
scenario and parameterize growth; do not create an unbounded cross-product.

Run only against isolated state directories, temporary repositories and explicit
test processes. Stress limits, timeouts and cleanup must prevent exhausting the
developer machine or touching live sessions. Controlled restart/crash scenarios
apply only to processes the harness owns. Network conditions and device coverage
must be recorded; unsupported environments are reported as not run, never passed.

### Evidence and comparison

Each run produces a machine-readable manifest and metrics plus a readable report:
revision/dirty-source identity, runtime/build versions, hardware/OS/surface,
workload parameters, seeds, warmup, repetitions, sample counts, latency
distributions, frame-time stalls, throughput, queue depth and resource trends.
Retain bounded traces and logs supporting failures. Measure useful completed
operations, not merely submitted work; track correctness failures separately.

Use matched-environment baseline comparisons and repeated confirmation before
calling a regression. Distinguish absolute experience-budget failures from
relative regressions, and noise from a reproducible trend. Set thresholds from
observed variance and agreed budgets. Keep long-run resource growth and recovery
time visible even when averages look good.

Provide quick local/PR scenarios and longer opt-in load, stress and soak suites.
Add CI execution/reporting where the environment is representative and stable;
make timing gates blocking only after noise and repeatability are understood.
Define commands and CI integration in the project; do not create scheduled jobs
or automations during backlog refinement.

### How results become backlog work

Every run should identify passes, budget failures, regressions, capacity limits,
correctness failures and inconclusive measurements. A repeatable finding becomes
one local ticket containing the smallest reproduction command/seed, affected
revision and environment, expected budget versus observed distribution, user
impact, supporting evidence and a proposed next investigation. A suspected cause
is labeled a hypothesis until isolated.

Deduplicate against existing findings and append new evidence rather than opening
one ticket per run. Route storage evidence to PERF-02 and configuration or UI
evidence to related areas. Prioritize by frequency, impact, supported workload and
recovery behavior; failure only at an exaggerated stress point is not automatically
urgent. No failure is also a useful result: record tested capacity and limitations.

Fix tickets close with a matched before/after comparison and the reproduction
retained in the suite. Extend coverage as new primitives ship. The project is
successful when it repeatedly finds and verifies useful improvements, not merely
when a dashboard or a collection of microbenchmarks exists.

## Existing evidence and limitations

- [`state-writer.ts`](../../apps/daemon/src/state/state-writer.ts) serializes
  the complete state document for a changed durable commit.
  [`owner-file.ts`](../../apps/daemon/src/state/owner-file.ts) performs an atomic
  file replacement with file/directory synchronization, and
  [`durable-document.ts`](../../apps/daemon/src/state/durable-document.ts) queues
  writes and publishes after save. This is a credible growth hypothesis, not
  measured user-visible slowness.
- [`conversation-host.ts`](../../apps/daemon/src/conversations/conversation-host.ts)
  persists coarse summaries and throttled progress heartbeats; it does not
  rewrite the global state document on every token. Do not confuse the state
  document with the entire Pi transcript or assume SQLite addresses both.
- [`chat-session.test.ts`](../../packages/renderer/src/chat/chat-session.test.ts)
  already checks frame-coalesced publication under 10,000 deltas and preservation
  of unchanged entry identity. These are useful behavior tests, not frame-time
  measurements or proof that large transcripts render cheaply.
- [`architecture.md`](../../docs/architecture.md) records disposable discovery
  workers to contain bundler memory retention observed with Bun 1.3.5. Verify
  current behavior before treating this historical workaround as a reason to
  replace the runtime.

## Architecture constraints

Keep the shared SDK, opaque authored data, single lifecycle owners and user
configuration contract. Default and custom views both belong in the audit:
configurability must not require duplicating subscriptions, full transcript
copies or durable state writers. Diagnose authored-view cost separately from
core cost. Establish performance expectations without prescribing a workflow.

If SQLite becomes justified, evaluate independently changing records under
transactions, with the database local to its daemon. Moving the same whole
document into one row does not remove whole-document processing. Preserve
commit-before-publication, ordering, restart/recovery, opaque draws and migration
of existing state. Include snapshot projection and transport costs: faster disk
writes alone might leave the user-visible delay untouched.

Useful primary references: [SQLite application storage guidance](https://sqlite.org/whentouse.html),
[React render profiling](https://react.dev/reference/react/Profiler), and
[Tauri's process model](https://v2.tauri.app/concept/process-model/).
They support candidate techniques and platform facts, not performance claims
about Tend.

## Delivery sequence and related work

- [PERF-01 — Build the benchmark harness and first end-to-end baseline](issues/01-responsiveness-baseline.md)
- [PERF-03 — Build configurable load and stress scenarios](issues/03-load-and-stress.md)
- [PERF-04 — Add soak and recovery testing](issues/04-soak-and-recovery.md)
- [PERF-05 — Report regressions and turn findings into backlog tickets](issues/05-reports-and-findings.md)
- [PERF-02 — Evaluate persistence growth and the case for SQLite](issues/02-persistence-growth.md)

Start with PERF-01. Build PERF-03/04 and reporting incrementally over that
harness; do not defer reporting until every scenario exists. PERF-02 is a
conditional investigation informed by the suite, not a required migration stage.

- [Configuration boundaries](../configuration/spec.md)
- [Visual pairing](../session-sheets/motivation.md)
- [SS-03 browser sheets](../session-sheets/issues/03-browser-sheets.md): investigate
  browser capability constraints here before proposing a whole-shell migration.
- [UX-06 status clarity](../ui-ux-audit-2026-09-04/issues/06-status-clarity.md):
  understandable pending feedback is complementary to latency measurement.

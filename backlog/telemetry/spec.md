# Technical telemetry

Brian's scope, 2026-09-05: latency, errors, resources and lifecycle diagnostics.
Feature-usage analytics is outside this project. The goal is to understand
Tend's behavior in real operation and connect that evidence to the
[performance engineering project](../performance/spec.md).

## Shared purpose

The performance suite supplies controlled workloads and repeatable comparisons.
Telemetry supplies observations from the running application. Both should use
the same operation definitions, timing boundaries, outcome codes and correlation
model, rather than building unrelated instrumentation.

The intended loop is: observe a problem → isolate the expensive/failing stage →
reproduce its workload in the suite → open a concrete issue → fix it → compare
before/after → verify the result in real operation. Observations do not promise
automatic reproduction; translate workload characteristics into synthetic
fixtures without requiring the user's conversation or repository contents.

## Questions the project must answer

- Why did opening or switching this session take so long: renderer work,
  transport, daemon scheduling, transcript loading or another dependency?
- Why did this action fail, and which operation, process incarnation and
  configuration activation did the failure belong to?
- Are queues, event-loop delay, memory, processes or other resources growing?
- Did a disconnect, reload or child exit recover normally? Which lifecycle
  stage is still waiting, and for how long?
- Is an apparent regression related to a particular build, platform, workload
  size or authored component rather than a different measurement environment?

## Proposed design

### Shared diagnostic contract

Define a small versioned vocabulary of neutral operations and outcomes at the
primitive boundaries. Instrument real ownership boundaries across renderer,
transport, local/remote daemon, storage, context hosting and agent adapters.
Observe authored calls without interpreting arbitrary workflow payloads.
Separate framework time, authored execution time and external/model waits.

Correlate an interaction across boundaries and asynchronous publication; identify
retry attempts and process/activation lifetimes explicitly. Existing invocation
IDs serve durable deduplication and must keep that meaning; tracing must not
change operation identity, authorization or replay semantics. Measure durations
using local monotonic clocks; cross-machine correlation must not depend on
subtracting unsynchronized wall-clock timestamps.

Evaluate [OpenTelemetry signals](https://opentelemetry.io/docs/concepts/signals/)
and [context propagation](https://opentelemetry.io/docs/concepts/context-propagation/)
as the standard foundation for traces, metrics and correlated logs. Validate the
actual Bun/browser/Rust boundaries and overhead before selecting SDKs/exporters.
The sweep recommends manual OpenTelemetry instrumentation and a locally run
Grafana LGTM visualizer, subject to an exact-runtime compatibility proof in
TEL-01. Brian requires a local visualizer and excludes external services for
this delivery. See the [runtime research](../research/2026-09-05-runtime.md)
for primary sources, compatibility limits and a smaller transient alternative.

### Signals that explain the system

Use operation traces for causal timing, metrics for distributions and trends,
and structured events/errors for lifecycle transitions and failures. Examples
include queue wait and depth, serialization/commit duration, stream rate and
coalescing, render/input timing, reconnect attempts, activation duration, live
resources, memory and event-loop delay where supported.

Keep metric dimensions bounded: operation, outcome, platform and similar
categories. Unique session/request IDs and arbitrary context/action names must
not create an unbounded metrics series per operation. Detailed correlation
belongs in appropriately retained traces/events. Availability varies by runtime;
report unavailable measurements explicitly rather than as zero.

Start with one interaction traced end to end, then extend to lifecycle and
resource questions. A catalog of unused counters is not the delivery goal.

### Collection, configuration and inspection

Collection level, sampling, retention and output destinations belong in user
configuration. Preserve Tend's no-fork principle: diagnostics and exports must
not require editing core or creating workflow-specific logging code paths.
Deliver bounded local capture/inspection; no Honeycomb or other hosted export
is included. A separately started local viewer must not become a dependency of
normal Tend operation. Live remote
telemetry transport must respect the existing connection/authority boundaries.

Use metadata such as counts, sizes, durations and typed outcomes by default,
without recording prompt text, code, board contents, arbitrary tool output or
credentials. Error normalization must account for messages that embed these
contents. Define allowed fields and any explicit richer diagnostic mode as
part of implementation design.

Provide a readable diagnostic report and machine-readable evidence that a human
and an agent can inspect. If diagnostic operations are exposed through Tend,
use the shared SDK and existing authority model. A useful first view is an
operation timeline with related errors and resource context; a custom dashboard
is optional, not a prerequisite for actionable evidence.

### Telemetry must remain bounded and nonblocking

Buffer/export work outside latency-sensitive operation paths with explicit
queue, memory, disk and retry limits. An unavailable sink or malformed diagnostic
record must not stall an operation or change its result. Surface dropped-data
counts and capture gaps so missing evidence cannot appear as a healthy run.
Define flush/shutdown behavior without extending process lifetimes indefinitely.
Telemetry is diagnostic, not a second durable state store or audit ledger.

The performance suite must compare disabled, normal and diagnostic capture modes,
including sink failure, high event volume and disconnected operation. Agree an
overhead budget and verify CPU, memory and latency cost. Benchmark collection may
be more detailed than everyday collection; label the mode on every result.

## Existing evidence

A targeted source search on 2026-09-05 found console-based error diagnostics in
conversation hosting, context hosting and state publication, plus enabled relay
observability in [`wrangler.toml`](../../apps/relay/wrangler.toml). It did not
find a shared application-wide trace/metrics layer in the paths checked.
[`daemon-server.ts`](../../apps/daemon/src/transport/daemon-server.ts) already
uses invocation IDs for durable operation handling; these are useful related
identifiers, not proof that distributed diagnostic correlation is implemented.
This was source inspection, not a live telemetry audit.

## Delivery and coordination

The [Effect runtime project](../effect-runtime/spec.md) has an agreed expansion
direction with a decisive supervisor comparison. Resolve EFF-01 before committing
to substantial telemetry runtime infrastructure. Signal vocabulary and independent
benchmark fixtures can be designed beforehand. Use the selected daemon execution
model while preserving cross-runtime correlation and a framework-neutral signal
contract; the full Effect migration is not a prerequisite for telemetry delivery.

1. [TEL-01](issues/01-contract-and-traced-interaction.md): agree the minimum
   signal contract and deliver one traceable interaction with an inspectable report.
2. [TEL-02](issues/02-resource-and-lifecycle-signals.md): extend the foundation
   with resource, queue, lifecycle and failure signals.
3. [TEL-03](issues/03-configurable-capture-and-inspection.md): deliver supported
   capture configuration, bounded collection and diagnostic inspection/export.

Build TEL-01 with minimum TEL-03 local inspection as one useful pass, starting
with session rename through durable commit and visible publication. Use a small
independent input-to-visible-result check. The full performance project comes
after features, reusing these timings and diagnostics; it does not block telemetry.
PERF-03/04 exercise overload/recovery; PERF-05 owns comparisons and the common
findings-to-backlog workflow. Telemetry contributes evidence to that workflow
instead of implementing a competing issue generator.

Engineering proposal: metadata-only off/normal/diagnostic capture modes,
time-limited detailed capture and bounded buffers/storage. Provide a responsive
diagnostic report and capture controls through Tend's authenticated shared client
on phone/iPad/desktop; a laptop-only localhost link is insufficient. Exact caps,
sampling and package versions are engineering choices validated in TEL-01/03,
not unanswered product prerequisites.

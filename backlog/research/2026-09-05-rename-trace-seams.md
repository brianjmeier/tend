# TEL-01 rename trace: implementation seams

Read-only preparation, 2026-09-05. No instrumentation or runtime compatibility
proof has been implemented by this investigation; TEL-01 remains open.

## Actual path and timing boundaries

`packages/renderer/src/client/shared-verbs.ts` sends `sessions.rename` and awaits
the procedure result. Desktop uses `apps/desktop/src/tauri-client.ts` and the
typed native unary bridge; the request currently carries method/path/body only,
and the response has status/content type/body. Mobile uses the page client and
the sealed connection. Automatic fetch instrumentation cannot cover all these
boundaries.

`apps/daemon/src/transport/procedures.ts` authorizes the user before dispatch.
`sessions/session-host.ts` validates the rename and ownership before queueing,
then checks current session ownership and its mutation lease again inside the
writer transaction. `state/state-writer.ts` allocates the committed revision,
waits for durable save, and invokes publication listeners. A failed subscriber
does not undo an accepted write. These are distinct outcomes, not one RPC timer.

The rename result is currently void. Observing any later snapshot, or merely
waiting for the response, does not prove that this operation's committed result
became visible. The implementation must correlate the actual commit revision
without changing rename authority or inventing a second durable operation log.
Record renderer receipt separately from a post-React-commit visible observation.
An independent UI fixture must check the expected renamed value; a trace callback
cannot serve as its own end-to-end correctness proof.

Capture the exact document returned by this `writer.write`, which the current
rename implementation discards. Sampling `writer.current()` after an RPC races
unrelated commits. Internal trace context must reach this particular write;
request-body decoding currently provides no separate trace carrier.

Remote rename adds `machines/remote-routing.ts` and a daemon-to-daemon RPC.
The owning daemon's revision is not the display revision: `snapshot-merge.ts`
remints revisions, including local writes presented through that merger.
`daemon-snapshot-projections.ts` serves merged snapshots to desktop and local
snapshots to phone. Correlation must account for source daemon instance plus
committed revision, projection, and presentation-stream revision; numeric revision
comparison alone is invalid. Keep this association ephemeral, outside durable
application state.

Same-value renames still commit, while unchanged visible content suppresses a
merged publication. Overlapping changes can also coalesce before delivery.
Distinguish already-visible and superseded/coalesced outcomes from missing
telemetry, refusal, and a new successfully observed frame. A commit does not
promise a unique rendered frame.

Use a logical interaction ID and per-attempt span IDs. Keep trace metadata outside
SDK input schemas and invocation identity. Explicit bounded propagation belongs
in the existing desktop/native and sealed transport contracts, not arbitrary
headers or a rename-specific payload field. A timeout/refusal/reconnect must not
silently become success because another attempt or snapshot was observed.

## OpenTelemetry evaluation to prove

OpenTelemetry JavaScript documents Node.js and browser support, but describes
browser client instrumentation as experimental and supplies no official browser
support list. That is insufficient evidence for Bun 1.3.5 or Tauri WebViews.
The browser tutorial makes asynchronous context management an optional explicit
choice. Prefer manual boundary propagation for this first interaction rather
than assuming browser async hooks preserve it.
Sources: [JavaScript runtime support](https://opentelemetry.io/docs/languages/js/)
and [browser setup](https://opentelemetry.io/docs/languages/js/getting-started/browser/).

The installed Effect **3.19.4** already exposes `Tracer.make`, `externalSpan`,
span links and explicit parent span options in `node_modules/effect/src/Tracer.ts`.
Current online Effect examples may describe a different major version. Compare
an OpenTelemetry SDK/exporter adapter against a small local bounded sink using
this existing tracer; neither is selected or compatibility-tested by this note.
Do not migrate authored async/await or renderer code into Effect for telemetry.

The correlation carrier should use random identifiers only. W3C Trace Context
prohibits sensitive data in its correlation fields; no name, path, prompt,
draw, message, source code or raw exception message is a trace dimension.
[Trace Context privacy requirements](https://www.w3.org/TR/trace-context/#privacy-considerations).

## Bounded first proof

1. Select the adapter only after the same nested-span fixture runs on the exact
   Bun build and supported browser/native surface, including cancellation and
   overlapping operations. Record compatibility gaps rather than extrapolating.
2. Capture one rename with separate intent, bridge, authorization, queue,
   persistence, publication, renderer receipt and visible-commit boundaries.
   Use a finite operation/outcome vocabulary and local bounded capture.
3. Hold the real writer's save seam in a disposable fixture; verify the visible
   name does not change before release and the timeline attributes the delay to
   persistence. Inject refusal and publication failure separately.
4. Exercise repeated/overlapping renames and reconnect. Missing spans stay
   visibly missing; local monotonic durations remain authoritative and remote
   clock offsets are not presented as precise cross-host latency.
5. Repeat an independent visible-result probe with capture off/on and report
   distributions, build identity and dropped records. Provide local timeline
   and machine-readable output without a required external collector.

This maps the next vertical slice; it does not start the full PERF project or
close the required physical/native evidence gaps.

Independent read-only review confirmed the local seams and supplied the remote
revision, projection, coalescing and exact-commit corrections above. It did not
run a compatibility proof or approve unbuilt instrumentation.

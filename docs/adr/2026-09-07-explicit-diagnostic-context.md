# Explicit diagnostic context

Status: accepted 2026-09-07; the version 1 request carrier is implemented.
Implementation status checked against source `baf949de` on 2026-09-14. This
records the carrier, not completion of the broader tracing acceptance tasks.

## Decision and scope

Use manual OpenTelemetry spans with explicit parent context across asynchronous
and transport boundaries. The demonstrated JS graph is API 1.9.0,
core/resources/sdk-trace-base 2.7.1 and semantic-conventions 1.39.0. The first
integration should use the basic provider; no automatic instrumentation, Node
SDK, async-hooks context manager or global provider registration is required.
Rust carries context and owns no second exporter. Exact dependency adoption and
shipped-artifact validation are subsequent scoped changes, not effects of this ADR.

Diagnostic context is optional, bounded, transport-only and non-authoritative.
It is never procedure input, authored JSON, an SDK argument or a durable invocation
field. It conveys causal parentage, not success, permission, work admission or
an instruction to enable capture. Existing operation semantics remain primary.

This decision covers one request carrier and the first signal vocabulary. It does
not implement spans, an exporter, a timeline, capture queues, rename correlation,
new routes or a changed public rename result.

## Closed version 1 request carrier

The native unary request gains one recognized optional member, `diagnostics`:

```ts
// Internal transport type; not exported on the authored Tend SDK.
type DiagnosticContextV1 = {
  schemaVersion: 1
  traceparent: string
}
```

Its keys are exactly `schemaVersion` and `traceparent`. No baggage, tracestate,
attribute bag, operation name, session identity, raw error or arbitrary headers
are admitted. The enclosing native request remains exact: method, path, body
and the optional diagnostics member only. Its operational route, method and body
validation is unchanged. Missing diagnostics means no incoming parent.

The matching HTTP representation is precisely these two headers together:

- `tend-diagnostic-version: 1`
- `traceparent: 00-<32 lowercase hex trace-id>-<16 lowercase hex parent-id>-<00|01>`

Version 1 accepts only that 55-character traceparent form, nonzero trace/span IDs,
and flags `00` or `01`. It does not accept W3C future-version extensions. This is
a closed Tend v1 carrier using a W3C v00 parent, not a general W3C parser promise.
The OpenTelemetry propagator receives a synthetic carrier containing only this
validated traceparent, never raw request headers or tracestate. HTTP header-name
matching is case-insensitive; value matching is exact. The headers must each have
one value. Missing pairs, duplicates/combined values,
whitespace inside the value, unknown carrier versions or invalid parents discard
the complete optional context; neither half is used alone. Compare each runtime-delivered header value as one string, without splitting or
per-element trimming. A comma-combined duplicate value fails the exact grammar.
Ordinary HTTP framing may remove delimiter whitespace before this check; test the
actual Bun-over-UDS behavior instead of claiming access to raw header lines.
`tracestate` and `baggage` are not consumed or forwarded by this contract.

The native member-value budget is 256 UTF-8 bytes in its compact JSON encoding
(no insignificant whitespace; key order cannot affect length), excluding the outer
`diagnostics` key. For HTTP, the combined UTF-8 bytes of the two runtime-delivered
header values have the same 256-byte budget. A valid pair is 56 bytes; the larger
budget distinguishes oversized invalid input rather than expanding the grammar.

Enforce the limits at the real boundaries: the TS caller checks before encoding,
daemon ingress bounds received header strings before semantic parsing, and native
code rechecks the decoded member after existing Tauri/Serde IPC decoding. This ADR
does not promise a pre-allocation cap or pre-parse byte visibility inside Tauri.
Transport/JSON framing and any existing decoding limits remain separate; implementation
must document their actual limits rather than assume a new raw IPC cap exists.

For native semantics, a non-object, wrong key set or nonscalar field type drops as
invalid without cloning or re-encoding arbitrary nested values. For the recognized
flat shape, compute compact encoded size with a bounded count that stops at 257,
then validate version and parent. Do not allocate a full oversized encoding merely
to reject it. The optional-member decoder must tolerate invalid values without
failing the operational request solely because of diagnostics. Invalid content is
not retained after the existing IPC decoder has consumed it. This is a bounded
best-effort semantic decoder for one recognized member, not an inner exact serde
struct whose error rejects the entire request.

The native adapter emits only the two named headers from a valid context. It
must not accept a caller-supplied header bag. Daemon ingress translates the valid
pair into a distinct internal execution-context member. Procedure input extraction
and authored action schemas never see it. Shared protocol code owns the vocabulary
and limits; the native mirror has matching fixtures. Browser/mobile/remote adapters
must deliberately use the same representation when their later integration is
implemented; this ADR is not proof those paths already propagate it.

## Invalid context and strict operational envelopes

Invalid, unsupported or oversized optional diagnostics are dropped as one unit;
an otherwise valid operation continues with no incoming parent. This includes
wrong type, null, missing/extra inner keys, invalid field values and an over-budget
member. It does not relax unknown top-level request fields or malformed operational
method/path/body, authority checks, cancellation, invocation metadata or body/frame
limits. An unknown outer member still refuses under the existing exact decoder.

The distinction applies after a request is valid enough to enter its existing
transport boundary. Malformed HTTP framing, invalid JSON, or a whole message that
exceeds existing transport limits may still refuse before the optional member can
be examined. This ADR promises no recovery from an invalid transport message and
no unlimited native IPC allocation merely to ignore diagnostics.

Record at most one increment per request at each receiving boundary in bounded
process-local counters, with only `invalid`, `unsupported-version` or `oversized` as reasons.
For a recognized scalar shape/header pair, choose oversized first, then an
unsupported version, otherwise invalid; invalid native shapes count as invalid
without recursively measuring their contents. A recognizable unsupported version
is a nonnegative safe integer other than 1 natively, or its canonical ASCII decimal
HTTP value; all other version forms are invalid.
Daemon drop counts occur only after ordinary body validation and the existing
applicable caller/authority path resolves, when internal diagnostic context is
attached. Requests refused earlier are not diagnostic drop events. Counting must
not add reauthorization to a retained replay or change an existing replay exception. Native counts occur after native operational request validation, at
its encoding boundary. A native drop emits neither diagnostic header, so the daemon
sees absence and does not count that same drop again. This is not a global exactly-
once counter across retries or intermediaries. Missing context is normal and does
not increment a drop count. Counters saturate
rather than wrapping. They retain no rejected values, request body, credentials,
caller identifiers or dynamic dimension. No disk entry, timer, retry, flush or
exporter is created by a dropped context. Any later counter export uses the same
bounded capture owner as other telemetry.

An incoming trace ID is untrusted correlation data even on an authenticated
request; it never proves the identity or completion of another operation. The
sampled flag is a hint subject to local capture policy, never a remote permission
to activate diagnostic mode, allocate an unbounded queue or bypass a capture cap.
No diagnostic parse/drop/export error may change an otherwise valid operation's
result or delay it on a sink. Operation failures remain failures with capture off.

## Authority, retries and exact commit correlation

Keep existing user/device/agent authorization and structurally namespaced
invocation identity. Diagnostic fields must not enter the namespace key, retained
answer, authored input, durable document or request replay decision. A retry, including a joined attempt, keeps
its existing invocation identity and may have a different diagnostic attempt span.
The first admitted attempt supplies the parent for the single execution; joiners
and replays never re-parent it and may have their own attempt spans. A missing or
invalid first parent remains missing; a later joiner does not backfill it.
Replay reports the actual retained result and creates no additional mutation.
Do not manufacture a second commit or invent a vanished parent span after expiry.

The first traced operation remains `sessions.rename`. Its public result stays
unchanged. Later instrumentation must use the exact document returned by that
operation's `writer.write`, not a subsequent `writer.current()` read. Writer
incarnation/revision and reader incarnation/revision are distinct correlation
facts; a greater merged-reader revision alone does not prove the renamed value
was visible. Correlation lives in bounded process-local capture state, not in
persisted draws or the public SDK. Those hooks and their lifecycle tests are
TEL-01.2 work, outside this carrier decision.

Matching frontend/native artifacts must ship together under the existing build-
identity rules before diagnostics is emitted; an older shell rejects the new outer
member. Do not claim this extension interoperates with an older shell, silently
retry without context on arbitrary operational failure, or add a second compatibility
mechanism here. The implementation proof must verify emission is confined to the
matched build and preserve the existing mismatch behavior.

## First signal vocabulary and measurement boundary

Trace records are versioned independently from the request carrier and have closed
fields. The first record schema uses literal `schemaVersion: 1` and
`operation: sessions.rename`; stages `intent`, `transport`, `authorization`,
`queue`, `commit`, `publication`, `projection`, `visible`; work kinds `framework`,
`authored`, `external-wait`; outcomes `ok`, `refused`, `cancelled`, `ambiguous`,
`incomplete`; runtimes `bun`, `native`, `webview`, `browser`; capture modes `off`,
`normal`, `diagnostic`. Rename must not invent authored/model work. The runtime
values reserve destinations, not implemented hooks. Future native observations
flow through the daemon capture owner if needed; they do not add a Rust exporter.

Optional normalized error codes are limited to `authority`, `input`, `persistence`,
`transport`, `cancelled`, `internal`, `unknown`. Raw messages/stacks and application
content are excluded. Trace/span/parent IDs, local attempt/sequence numbers and
exact commit/observation identities belong only in bounded trace records, never
metric labels or authority. Attempts/sequences/revisions are nonnegative safe
integers, and capture retires before overflow. A process-incarnation ID is a random opaque string
of at most 64 ASCII bytes, not a PID, hostname, credential or session ID.

Measure finite nonnegative durations with one local monotonic clock. Queue time
ends when the writer invokes the update; commit ends after durable persistence;
publication records delivery; projection and visibility are separate observations.
Wall time is an optional display hint, never a cross-machine subtraction. Remote
links retain causal order with unknown transit duration when clocks are skewed.
Missing, coalesced or superseded observations remain incomplete rather than being
inferred from HTTP success or a later unrelated revision.

Provisional capture caps for the first integration are 2 KiB per encoded record,
1,024 records and 2 MiB per queue, 256 correlation entries with 60-second expiry,
and a 15-minute diagnostic window. These are proposed engineering bounds to measure,
not demonstrated overhead guarantees. Existing daemon runtime ownership must own
any later queue, expiry or flush lifecycle. This ADR creates none of those resources.

## Evidence and limits

The exact cached graph passed 3 checks / 24 assertions on development Bun 1.4.2,
in standalone Chrome 149 and in a standalone macOS AppKit WKWebView host. Browser
and WK each passed automatic load and explicit repeat with the same bundle. Native
PRs #24/#27 independently prove header/body byte carriage through the sealed test
door and fix that fixture's missing runtime scope. They do not prove the production
UDS diagnostic member proposed here.

The standalone Chrome/WK bundle SHA is
`fcbb5a156de357204741c1ae8209c10ce60f15816ad2958d70362bc4feb1dd71`.
[PR #24](https://github.com/brianjmeier/tend/pull/24) and
[PR #27](https://github.com/brianjmeier/tend/pull/27) retain the merged native changes.
The source-bound standalone receipts remain in the reviewed delivery proof packet,
not in shipped runtime code. These externally retained results establish
compatibility of the evaluated primitives, not packaged Linux execution, actual
Tend desktop/mobile propagation, a local viewer/exporter, full rename visibility,
queue overload, overhead or graceful JavaScript disposal. WK cleanup covers the
owned host group; OS-managed WebKit helpers/state are not claimed fully retired.
No installation or runtime expansion follows from these historical receipts.

## Implementation ownership and required proof

The carrier now exists in `packages/protocol/src/diagnostic-context.ts` and its
shared fixture tests, `native/tend-shell/src/desktop/uds.rs`,
`apps/desktop/src/tauri-client.ts`, and `apps/daemon/src/transport/daemon-server.ts`.
The desktop adapter validates and copies the optional context before native IPC;
the Rust boundary revalidates it and emits the two headers. Daemon ingress decodes
the headers into internal execution context, separate from procedure input.
Colocated tests cover malformed/oversized values, native serialization, adapter
isolation and Bun-over-UDS header handling. These source and test references
supersede the original pending-carrier status, not the historical evidence above.

The carrier acceptance contract remains: valid and absent context; every invalid
and oversized form; unknown outer-field refusal; exact native HTTP serialization;
context exclusion from authored input and durable answers; authority refusal with
and without diagnostics; and retries with changed context that retain one mutation
and the original result. Include actual Bun-over-UDS header cases (duplicates, combined values and HTTP
delimiter whitespace), body/frame limits, first-admitted versus joined parentage,
and matched-build emission/mismatch behavior, not just pure codec cases. No new exporter or telemetry dependency is needed for those contract tests.

The full traced rename, local viewer, unavailable-sink behavior, device matrix and
independent timing/overhead probe follow their existing TEL acceptance tasks. Do
not count this ADR or standalone compatibility results as those outcomes.

# Implementation contracts — coordinator-owned

The user authorized implementation with parallel GPT-6 Astra / low reasoning slices. Read `spec.md` and the repo law first. These concrete interfaces refine the proposal; coordinate changes before crossing ownership boundaries.

## Conversation slice

Shared DTOs and budgets are `packages/protocol/src/conversation-pages.ts` (coordinator owns this file). A snapshot remains a tolerant object with `messages`; add `page: ConversationPage`. The catalogued read still returns `items` for a page and adds `page`; a content request returns `ConversationContentAnswer`. Controls remain present. No duplicate full message array in the response. Stream-only recent pages and unary older/newer/detail reads use identical projection logic.

Agent A exports a `createConversationPager({ incarnation?: string })` from `apps/daemon/src/conversations/conversation-pages.ts`. Its API is `snapshot(sessionId, state): ConversationState & { page: ConversationPage }`, `read(sessionId, state, query?: ConversationRead): (ConversationState & { page: ConversationPage }) | ConversationContentAnswer`, `progress(sessionId, state, event): unknown`, `forget(sessionId): void`, `close(): void`. All methods are synchronous data projections; runtime ownership, admission and durable reads remain caller-owned. If additional host changes are necessary, Agent A owns the host and stream source, but must preserve the coordinator's integration hooks. The coordinator will supply one pager shared by stream and catalogued read at the bootstrap/session-host seam; do not create separate pager identities for the same session.

No copied full-content cache: resolve references against indexed original messages/current field values and validate source version. Keep at most 32 per-session indexes in an LRU, references can explicitly expire. Keep index overhead under 16 MiB total; bound/evict and surface refusal when one index cannot fit. Index capacity never changes the provider history. Remove the old 500-row truncation from authoritative history reads so older pages can reach earlier entries. Bound file reads as existing code does, with explicit failures instead of a false empty transcript at resource limits.

Null entry IDs require provisional keys and stable adoption when durable IDs appear. Ambiguous rewrite invalidates generation. Reuse equal source/index across control-only updates; do not JSON stringify full history on every token. A recent window page must replace only its declared coverage. Expose oversized source messages through refs; known Pi fields can have tolerant previews, unknown ones become a visible deferred entry. No workflow/tool-name special cases.

## Codec slice

Agent B owns `packages/protocol/src/stream-objects.ts` and tests, plus daemon encoder/helper files under transport. Define `encodeStreamObject(value, {maxObjectBytes?, gzip?, signal?}): AsyncGenerator<Uint8Array>` and `createStreamObjectConsumer({maxObjectBytes?, gunzip?, onObject, onFailure, onClosed?})` with `receive(bytes): Promise<void> | void`, `closed(): Promise<void> | void`, `cancel(): void`. Consumer must process plain small fixture records synchronously when idle to preserve the existing callback contract; async gzip work serializes later records within a bounded input queue. Returned completion lets fetch/remote clients apply real backpressure. No silent dropping. If native callbacks overrun input capacity, terminate with a typed resource refusal.

Small logical events (<4 KiB) can remain direct NDJSON; any larger event uses begin/block/end envelopes. Outer codec has its own explicit version. Each reconstructed logical object retains its original semantic envelope (protocolVersion/streamId/sequence/etc.). Logical protocol version 1 is unchanged; the coordinator bumps build identity so unsupported peers refuse the new build. All direct records still obey 128 KiB outer limit. Do not stringify reconstructed objects into the old framer; call semantic object consumers directly.

64 KiB raw blocks, 128 KiB framed record cap, 512 KiB chat object cap, 32 MiB board cap. At most one active object per consumer, 1 MiB queued compressed input per consumer; global active decoder budget 64 MiB in the renderer with explicit resource refusal. Abort or finish releases reservations. Gzip uses async platform implementations with bounded output consumption; no synchronous zlib in the hot path. Base64 helpers can reuse protocol frame utilities. Use identity if gzip is unavailable or framed bytes would grow. Encoder caches: none in this delivery. At most two daemon compression jobs at once, with cancellable bounded admission (32 waiting jobs maximum). Runtime adapters must be scoped and joined.

Provide `encodeObjectByteStream(source: ReadableStream<Uint8Array>, options)` only if useful for integration, but it must consume one logical NDJSON event at a time and encode lazily, release source on failure/cancel, and never accumulate multiple large records. A direct event-source encoder is preferable where feasible. Agent B can implement a bounded board source helper; coordinator owns daemon-server wiring. Never modify sealed cryptography to add compression.

## Renderer slice

Agent C owns chat/, relevant sessions/ files, and boards/board-stream.ts plus their tests. Integrate codec from the exported interface above (coordinate if B changes it). Chat's semantic receive logic should accept a reconstructed object directly. Keep plain small test fixtures synchronous. Expose `onProtocolFailure?(detail: string)` through subscribe handlers; coordinator owns port type and native/browser adapters. On deterministic protocol refusal stop automatic retry and show a useful error.

Port signature becomes `transcript(sessionId, query?: ConversationRead): Promise<unknown>`. Older/newer page reads and content detail use this same port. Agent C defines its controller UI methods and adds real paging buttons/window behavior in SessionSurface. Use 8 MiB history cache and 8 MiB detail budget per active controller, max four concurrent reads; pin visible range. Cancellation and stale-response fences are required. No new dependencies. Preserve old in-test small snapshots without `page` as a compatible fixture path, but production never falls back to full reads.

## Coordinator integration ownership

All files outside the three named slices, including protocol client/catalogue, procedures, session-host, bootstrap, daemon-server, remote channel, desktop/browser client, versions, integration tests and docs. Send integration needs instead of editing these files. Agent B may receive native/remote ownership after the first join. No commits, pushes, installs or external changes for this implementation unless the user asks. Temporary parser PR #88 stays separate.


## Final refinements

Build identity is 0.0.1-alpha.15. Separate encoder and decoder active raw-buffer reservations each cap at 64MiB. Live readers discard interrupted transfers on EOF and reconnect; strict finite RPC decoding still refuses truncation. A 30-second idle transfer timeout releases assembly and closes the live attempt; heartbeats do not extend it. Deterministic complete-object corruption/resource refusal stops automatic retry. The daemon yields an event-loop turn per compression job so control work can run between blocks.

The renderer history budget conservatively accounts for six times the wire footprint; oversized current controls remain explicitly read-only with content links. Detail pages mount only one 64KiB segment, with UTF-8 boundaries preserved. Stable provisional entry keys survive durable-ID adoption without an extra alias map.

## Review refinements

Overlapping retained history is replaced as disjoint coverage, with cursor boundaries preserved. Generation-only rewrites do not restart delivery custody. Canonical JSON content identity and serialization ignore provider property-order changes while preserving values. Temporary stream memory/compression contention is `resource-busy` and follows live reconnect; permanent object-size refusals remain terminal. Four daemon reads may run with 32 bounded FIFO waiters. Incoming block fragments, but not blank transport heartbeats, count as transfer progress.

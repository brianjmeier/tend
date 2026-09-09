# Bounded conversation loading and compressed board streams

Status: implemented locally; integrated verification and remaining device measurements are recorded in [implementation.md](implementation.md).

Visual companion: [interactive data-flow walkthrough](flow.html).

Separately requested temporary mitigation: [PR #88](https://github.com/brianjmeier/tend/pull/88) raises the shared parser limit from 4 to 64 MiB. It changes only the parser and its tests, not this plan. The 77 protocol tests passed; the full suite did not pass because of missing dependencies and sandbox server failures. No installation was performed. The larger limit buys usability while this bounded-delivery design is implemented; it does not reduce memory, transfer or rendering costs.

## Outcome and scope

Opening a conversation loads recent turns immediately; scrolling back loads older turns. Large message bodies can be opened without making every conversation load carry them. Live activity continues during history loading. Board snapshots also travel compressed in bounded pieces, and become visible only when a complete revision has arrived.

Follow T3 Code's strategy: reduce the requested data, paginate history, compress the selected data, and keep rendering and live delivery bounded. Adapt it to Tend's snapshot authority and existing transports. This plan covers conversation loading, board delivery, common framing/compression, all receiving adapters, and acceptance. It does not change authored workflow semantics or install anything into the daily driver.

First delivery keeps session whiteboards in the complete board snapshot. Moving unopened whiteboards to separate subscriptions is a subsequent, measured optimization: it changes the client contract and deserves its own design. Board entity deltas are also deferred. Neither is required to fix oversized records or deliver compression.

## Evidence and current code

The affected conversation produced a 5,316,327-byte snapshot line, exceeding the shared 4 MiB wire-line limit. Replaying that input reproduced the parser refusal. Chat maps protocol refusal to closure and loses the useful explanation. Compressing that same giant line alone cannot fix a limit applied after decoding.

An illustrative benchmark of its 207 messages found whole-history gzip at 3.378 MB versus 3.383 MB for five independent pages: about 0.15% extra bytes, with roughly 51 ms compression either way. The newest 50 messages were still 2.13 MB raw. These are local Mac measurements, not iPad results or proposed page sizes.

| Responsibility | Existing code to adapt |
| --- | --- |
| Full authoritative messages, aligned entry IDs, epoch and revision | `apps/daemon/src/conversations/conversation-state.ts`, `conversation-host.ts` |
| Snapshot/progress delivery and coalescing | `apps/daemon/src/conversations/conversation-stream.ts` |
| Board stream and conversation routing | `apps/daemon/src/transport/daemon-server.ts` |
| Remote forwarding and board merge | `apps/daemon/src/transport/daemon-channel-client.ts`, `apps/daemon/src/state/snapshot-merge.ts` |
| Shared wire limits and public client ports | `packages/protocol/src/wire-lines.ts`, `wire-vocabulary.ts`, `client.ts` |
| Catalogued transcript read | `packages/tend/src/index.ts` (`sessions.transcript`) and its daemon implementation |
| Renderer decoding and chat state | `packages/renderer/src/chat/chat-stream.ts`, `chat-session.ts`, `chat-protocol.ts` |
| Visible chat window and scroll behavior | `packages/renderer/src/sessions/SessionSurface.tsx`, `use-chat.ts` |
| Board decoder and browser client | `packages/renderer/src/boards/board-stream.ts`, `packages/renderer/src/client/page-client.ts`, `shared-verbs.ts` |
| Sealed transport | `apps/daemon/src/transport/answer-frames.ts`, `apps/daemon/src/phone/sealed-door.ts`, `seal-client.ts` |
| Native byte bridge, requests, sealed proxy | `native/tend-shell/src/desktop/board_stream.rs`, `uds.rs`, `native/tend-shell/src/connection/{line,proxy}.rs` |

The existing renderer already windows visible conversation entries. Extend that mechanism to request real history pages; do not add a list dependency by default. Pi bodies are opaque in `conversation-state.ts`, and entry IDs can temporarily be null. The current wire sequence is scoped to one connection. None of these can be silently treated as T3's durable database IDs and replay cursor.

## Overall data flow

```mermaid
flowchart TD
  P[Pi session and authoritative history] --> H[Daemon conversation owner]
  H --> I[Indexed entries and timeline generation]
  I --> Q[Select recent or older bounded page]
  Q --> V[Tolerant previews and exact content references]
  H --> L[Current control state and transient live activity]
  W[Committed contexts, sessions and opaque draws] --> B[Complete board revision]
  V --> E[Shared bounded object encoder]
  L --> E
  B --> E
  E --> C[Independent gzip blocks when worthwhile]
  C --> N[Bounded NDJSON transport records]
  N --> D[Desktop socket and native byte bridge]
  N --> R[Daemon-to-daemon channel]
  N --> S[Encrypt on sealed phone connection]
  S --> U[Decrypt on phone]
  D --> X[Shared decode, limits and object assembly]
  R --> X
  U --> X
  X --> M[Chat page merge or atomic board publication]
  M --> UI[Render visible rows and current board]
```

The remote daemon remains authoritative for its conversation. The configured daemon routes reads through the existing authenticated channel and merges board state as today. Each hop decodes where it actually consumes objects and re-encodes where it creates a new response. Never compress an already compressed envelope again.

## 1. Conversation index, pages and full content

Add pure page-selection and content-reference modules under `apps/daemon/src/conversations/`; inject encoding/runtime work separately. Build an index when authoritative history changes, not on every network request. Initially this indexes the host's existing history in memory: this plan does not claim to remove Pi's own full-history load or daemon retention. Measure that cost separately.

Each entry needs a stable transport key, ordering anchor, and content revision. Use a durable Pi entry ID when available. While absent, allocate a key owned by the current daemon incarnation and timeline generation; carry an explicit alias when reconciliation supplies the durable ID. Never use array offsets as identity. If reconciliation cannot prove identity, invalidate that history generation and reload the bounded recent page.

Introduce `timelineGeneration` independently of `epoch`. Revive changes epoch; fork, compaction, transcript replacement or incompatible reconciliation can change the timeline without reviving the child. Ordinary append must not invalidate older cursors. Scope every cursor and content reference by session, daemon incarnation, epoch and timeline generation.

Initial defaults to test: 10 user turns on open, 20 on older-page requests, 512 KiB maximum decoded page including metadata. A tolerant Pi adapter identifies known user boundaries, preserves unknown messages as entries, and falls back to bounded entry groups when no user anchor exists. No tool-name or workflow-specific behavior enters core.

Selection algorithm:

1. Capture one immutable state/index revision. Resolve a validated, session-scoped cursor to an exclusive ordering anchor.
2. Walk backward over indexed turn groups; include newest groups until the turn or byte budget is reached. Return entries in chronological order.
3. Make oversized known content a short preview plus exact content reference. Unknown oversized bodies become an explicit deferred body, never silently discarded JSON. Retain the original bytes/source for later reads.
4. If one turn has too many entries even after projection, split at an entry boundary and mark the continued turn. The next cursor must advance. Do not let a huge turn bypass the page cap.
5. Return identities, snapshot revision, covered range, entry aliases, `hasOlder`, and next cursor. Bound current queues, dialogs, fork choices and metadata too; large values use explicit detail reads with complete content available.

Extend the existing catalogued `sessions.transcript` read with an explicit discriminated request for recent page, older page or content segment. Update its schema, public result types and all projections together. Inventory existing callers before replacing the full-result contract; no hidden unbounded fallback may remain in reconnect, gap repair, fork selection or export callers. Reads retain ordinary session authorization and remote routing. These are reads, not new write verbs.

Full-content reads return bounded segments identified by content revision and cursor; render text progressively or assemble under an explicit viewer budget. Bind references to retained source identity: changed or evicted content returns a typed stale-reference response, not bytes from a different message. The user can refresh the current entry. Read-time previews are transport representations; they never modify Pi history, authored draws or SDK write results.

```mermaid
flowchart LR
  A[History: oldest to newest] --> B[Find exclusive cursor anchor]
  B --> C[Select up to 10 or 20 turns]
  C --> D[Preview large bodies]
  D --> E{Fits 512 KiB?}
  E -- yes --> F[Page and older cursor]
  E -- no --> G[Reduce groups or split oversized turn]
  G --> D
  F --> H[Compress bounded blocks]
  F --> J[Open detail on demand]
  J --> K[Exact bounded content segments]
```

## 2. Bootstrap, live events, paging races and reconnect

Use Tend's existing stream to carry the initial bounded recent snapshot followed by live activity. This provides an atomic subscription handoff without adding a durable replay log just to imitate T3's separate HTTP bootstrap. Older pages use ordinary bounded reads. Compression is independent of whether a page arrives through a finite read or the initial stream.

The daemon must register the subscriber and capture its baseline within one serialized owner operation, before awaiting projection or compression. Queue subsequent activity with a fixed byte budget while encoding the baseline. If overflow occurs, replace queued transient paint with a newer bounded authoritative baseline. No unbounded event backlog.

Keep two clocks distinct: connection sequence detects missing transport records; conversation revision orders state/progress. Add the timeline identity above to determine whether historical pages still apply. Do not expose an `afterSequence` reconnect parameter for the current connection-local sequence.

```mermaid
sequenceDiagram
  participant UI as Chat controller
  participant O as Daemon owner
  participant C as Encoder
  UI->>O: Subscribe to session
  O->>O: Register listener and capture baseline R atomically
  O->>C: Recent page and current state at R
  Note over O: New activity queues within byte budget
  C-->>UI: Bounded baseline at R
  O-->>UI: Activity after R, in order
  UI->>O: Older page before anchor A
  O-->>UI: New live activity may arrive first
  O-->>UI: Older page with covered range and identity
  UI->>UI: Validate identity, merge older range, preserve live state
```

The controller owns historical loaded ranges separately from the latest authoritative recent window and ephemeral live tail. A recent snapshot replaces only its declared coverage plus current control state. It must not erase loaded older ranges. Older-page responses never overwrite current draft/status/dialog state. Deduplicate by stable key, reconcile explicit aliases, and preserve object identity for unchanged entries.

For an incompatible timeline, abort pending reads, clear incompatible ranges and transient paint, then request a fresh bounded baseline. For a connection interruption within the same incarnation, keep the last visible state marked reconnecting; validate retained ranges against the new baseline before reuse. A daemon restart changes incarnation even if epoch values happen to match.

Progress remains transient. Bound large progress payloads through the same adapter/reference mechanism. Coalesce replacement-style partial outputs; never drop append-style text while pretending it is complete. If progress is lost, request a bounded authoritative repair; if the provider cannot reconstruct the in-progress tail, mark it interrupted until the next authoritative settle. Never fetch the entire transcript as gap recovery.

Prepending history records the first visible entry key and its pixel offset, applies the page, then restores that anchor. Follow the newest output only when already near the bottom. Bound retained offscreen pages and detail content with an LRU; retain cursor boundaries so evicted ranges can be refetched in either direction. Do not evict the visible range, focused selection, or active live tail.

## 3. Common compression and framing algorithm

Choose an application-level bounded envelope shared by all transports. This avoids relying on automatic HTTP decompression, which does not automatically apply to synthetic Responses from the sealed connection. Native transports can remain byte carriers; decoding belongs in the TypeScript consumers that interpret these objects. Audit every native size bound and route admission anyway.

Proposed codec module: `packages/protocol/src/stream-objects.ts`, with pure validation and assembly contracts. Inject asynchronous gzip/gunzip functions at runtime; no Bun imports in shared protocol code. Daemon compression runs in its scoped asynchronous runtime. Browser/renderer decompression uses the available platform primitive, with explicitly negotiated identity fallback. No new dependency is assumed.

An object transfer consists of `begin`, ordered `block`, and `end` records. Begin names object kind, transfer ID, identity/revision and declared decoded length. Each block names its index, encoding, raw length, and base64 bytes. End closes the expected byte/count totals. The receiver validates metadata before allocation, checks actual decoded lengths incrementally and parses the assembled UTF-8 object only after completion. Gzip's integrity check is additional protection; identity blocks get the same count/length/order checks.

Starting budgets, subject to acceptance measurements:

| Budget | Initial choice | Purpose |
| --- | --- | --- |
| Raw compression block | 64 KiB | Bounded CPU work and queue fairness |
| Complete NDJSON record | 128 KiB maximum | Includes base64 and metadata; well below existing 4 MiB limit |
| Chat page/control object | 512 KiB | Also below the existing 1 MiB unary bridge ceiling after encoding overhead |
| Assembled board revision | 32 MiB | Explicit resource ceiling; never silent truncation |
| Compression threshold | 4 KiB | Skip tiny records; retain gzip only if complete encoded representation is smaller |
| Pending authoritative state | One current transfer plus one newest pending revision | Prevent slow clients retaining every state |

These values are proposals, not measured device guarantees. Encoding selection compares actual framed sizes, including base64. Blocks are independently compressed, so pages remain independent and long transfers do not hold one enormous compression dictionary. Benchmark 64 KiB against larger blocks before freezing it; the earlier 0.15% result measured page compression, not this block size.

Bound total active transfers and cache memory, not just each block. A board encoder has at most one active object per stream. Use fair bounded writes so board traffic cannot queue megabytes ahead of chat/control frames. Cancellation, timeout, shutdown and decompression failure release buffers and owned tasks. Compression cache keys include object identity, revision, projection version and codec; never cache sensitive contents outside the owning process or keep unreferenced histories indefinitely.

```mermaid
flowchart LR
  O[Selected logical object] --> U[UTF-8 serialization]
  U --> B[64 KiB raw blocks]
  B --> G{Gzip saves framed bytes?}
  G -- yes --> Z[Gzip block]
  G -- no --> I[Identity block]
  Z --> F[Base64 and bounded envelope]
  I --> F
  F --> S[Seal if phone connection]
  S --> T[Transport]
  T --> D[Unseal if needed]
  D --> V[Validate record and sequence]
  V --> X[Decode within raw-byte budget]
  X --> A[Assemble one bounded object]
  A --> P[Validate and publish]
```

Do not feed a reconstructed multi-megabyte board through the old line framer again. The outer records satisfy its limit; the object decoder enforces the separate board budget. A partial UTF-8 code point may cross raw blocks, so decode UTF-8 after assembly or with a streaming decoder, never separately per block.

## 4. Board publication and backpressure

Keep `WireSnapshot` complete, immutable and monotonically revised. Preserve arbitrary draws byte-for-byte semantically. The existing producer already coalesces snapshots; apply this policy before expensive serialization/compression as well.

While revision R transfers, retain only the newest pending revision. Finish R, then send that latest revision. This guarantees progress under continuous updates and avoids repeatedly cancelling a nearly complete board. Controls can run between blocks. A disconnected or stalled consumer cancels the transfer. An oversized board produces an explicit typed size error, retains the previous visible board, and does not loop on identical automatic retries.

```mermaid
stateDiagram-v2
  [*] --> ShowingR
  ShowingR --> ReceivingNext: begin newer revision
  ReceivingNext --> ReceivingNext: validate and append bounded block
  ReceivingNext --> ShowingNew: end and complete validation
  ReceivingNext --> ShowingR: disconnect, invalid block or timeout
  ShowingNew --> ReceivingNext: newest pending revision
```

At no point may half the sessions be from one revision and half from another. Daemon-to-daemon consumers obey the same complete-publication rule before snapshot merge. Recovery keeps the last complete board and reopens for a fresh snapshot; it does not need missing-block replay.

## 5. Failures and compatibility

Use distinct outcomes for stale cursor/content, missing session, incompatible timeline, unsupported codec/protocol, malformed transfer, resource limit and transient transport loss. Preserve the reason through renderer handlers and native adapters. Stale reads refresh; transient loss backs off; deterministic protocol/size failures surface a useful message instead of retrying forever. Existing build-skew handling stays authoritative.

Land the wire change together at both ends. Update protocol constants and the build/version sources required by `docs/rebuild-plan.md`; retain dependency-boundary tests. Identity versus gzip is an encoding negotiation within the new protocol, not a fallback to the old unbounded snapshot. Confirm every new/extended route passes the existing native allowlist, phone authorization and remote owner routing. No per-call Node/Bun processes, installs, publishing or daily-driver mutations.

## 6. Behavior-first verification

Write failing behavior tests before implementation in each owning slice. Use synthetic histories with equivalent sizes and shapes, not committed private session contents.

| Scenario | Required result |
| --- | --- |
| Original failure shape: >5.3 MB transcript | Recent page displays; no record exceeds its limit; no full-transcript repair |
| One huge message, tool body or unknown payload | Small explicit preview/reference; full content recoverable in bounded reads |
| Huge turn or transcript without user messages | Paging advances without gaps, duplicates or infinite cursors |
| Live message during older-page request | New output remains; old page cannot roll back current state |
| Fork, compaction, ID reconciliation, revive and daemon restart | Correct aliasing or explicit invalidation; stale response cannot publish |
| Disconnect after every possible block boundary | No partial board publication; bounded cleanup and recovery |
| Corrupt gzip, wrong length/order, unsupported codec | Typed refusal before exceeding allocation limits |
| Incompressible and multi-byte UTF-8 data | Exact round trip; identity chosen where smaller |
| Slow consumer and continuous board changes | One pending latest revision; progress without unbounded queue |
| >4 MiB board with opaque nested draws | Exact complete revision delivered through every consuming transport |
| Concurrent board transfer and chat activity | Control/chat scheduling remains responsive; measure queue latency |
| Prepend history, eviction and full-detail expansion | Scroll anchor preserved; visible/focused content retained |
| Shutdown during page read or compression | Admission closes, operations cancel/join, no late publication |

Run targeted `bun test` suites during slices, then `bun test`, `bun run check-types`, `bun run check-deps`, `bun run build`, `bun run build:mobile`, `bun run build:sidecar`, and Cargo tests using `.cache/` as the target directory. Run mobile/native build gates available in the environment and report unavailable prerequisites accurately. Do not run install-types or installation scripts against user configuration.

Performance report: raw and encoded bytes; initial useful paint; JSON/codec time; peak assembly/cache/queue bytes; scroll retention; reconnect time; concurrent board/chat latency. Compare whole history, paged identity and paged gzip using representative compressible and incompressible fixtures. Test actual iPad behavior when an isolated build is available; Mac decompression timings are not a substitute. A build/installation request is separate from this planning task.

## 7. Implementation sequence and subagents

Use a coordinator plus at most three concurrent subagents. Start with shared contracts, then parallelize by exclusive ownership. Do not assign independent agents to conversation and board edits in the same server file.

```mermaid
flowchart TD
  C[01 Coordinator: contracts and failing fixtures] --> A[02 Agent A: daemon paging and live ownership]
  C --> B[03 Agent B: codec and board framing]
  C --> D[04 Agent C: renderer history and error handling]
  A --> E[05 Coordinator: routes, catalogue and adapter integration]
  B --> E
  D --> E
  E --> F[06 Agent B: native and remote transport acceptance]
  E --> G[07 Agent C: end-to-end and performance evidence]
  F --> R[Coordinator: complete gates and review]
  G --> R
```

The coordinator first owns `packages/protocol/src/client.ts`, `wire-vocabulary.ts`, `packages/tend/src/index.ts`, all catalogue implementation wiring, `daemon-server.ts`, `page-client.ts`, `shared-verbs.ts`, version files and this ledger. Define DTOs and integration functions in ticket 01 so agents implement against one agreed interface. Only the coordinator edits shared integration files unless ownership is explicitly transferred.

Agent A owns `apps/daemon/src/conversations/`: index, aliasing/generation, page projection, detail reads, bounded initial/live stream, and unit tests. Agent B initially owns new protocol codec files, codec tests and board encoding helper modules; server wiring stays with the coordinator. Agent C owns `packages/renderer/src/chat/`, relevant `sessions/` UI files and `boards/board-stream.ts`: page merging, scroll/retention, decoding hooks and visible failure behavior.

After integration, Agent B takes exclusive ownership of transport acceptance and necessary native/remote adapter changes. Agent C takes acceptance/performance tooling in `tests/acceptance/` and an isolated benchmark path. Agent A can review cursor/identity race coverage without editing another agent's files. Review findings go to the file owner.

The user authorized this implementation with parallel GPT-6 Astra low-reasoning slices. Two agents completed the daemon/renderer and codec/native slices; the coordinator completed catalogue, server and client integration. See the implementation report for verification and limitations.

## Decisions and remaining measurements

- Adopt T3's paging strategy; preserve Tend's atomic stream bootstrap rather than invent a replay log.
- Compress conversation and board objects with one codec before sealed encryption.
- Preserve complete board snapshots and opaque draws; defer separate whiteboard subscriptions and board deltas.
- Introduce explicit timeline identity, stable entry aliases and bounded content reads.
- Measure block size, page budgets, board cap, cache caps and iPad CPU/memory before freezing performance defaults. The contract ticket must set concrete total cache/transfer budgets before parallel work starts.
- Investigate provider reconciliation and very large cold histories in ticket 02; in-memory indexing does not by itself solve upstream cold-load cost.

Research basis: T3 Code source inspected at `6c583620ff7ad3235b135af7107c0543467eecfa`: [turn limits and history merge](https://github.com/pingdotgg/t3code/blob/6c583620ff7ad3235b135af7107c0543467eecfa/packages/client-runtime/src/state/threads.ts), [payload projection](https://github.com/pingdotgg/t3code/blob/6c583620ff7ad3235b135af7107c0543467eecfa/apps/server/src/orchestration/ActivityPayloadProjection.ts), [snapshot queries](https://github.com/pingdotgg/t3code/blob/6c583620ff7ad3235b135af7107c0543467eecfa/apps/server/src/orchestration/Layers/ProjectionSnapshotQuery.ts). These are references for the approach, not code to copy wholesale.

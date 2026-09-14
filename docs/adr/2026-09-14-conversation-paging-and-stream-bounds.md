# Conversation paging and stream bounds

Status: implemented decision, documented from source at `baf949de` on 2026-09-14.
This records existing behavior; it introduces no limit or protocol change.

## Decision

Read conversation history in bounded pages and fetch large message content
separately. Preserve provider payloads and stable entry identity. Live progress is
temporary paint over authoritative state; a slow reader recovers through a fresh
snapshot instead of retaining an unbounded progress backlog.

The default recent page contains up to ten turns; older/newer reads use twenty.
The serialized page budget is 512 KiB, so byte limits can end a page sooner.
Unknown transcripts and oversized turns advance in bounded entry groups. A
`continuedTurn` flag identifies a partial turn; a cursor is an exclusive boundary,
not an entry identity. Pages retain stable keys across ordinary appends and
provisional-to-durable ID adoption. Cursors include session, incarnation, epoch
and generation; a changed timeline refuses stale references.

Entries larger than 8 KiB receive a shaped preview, normally preserving up to
4 KiB of text head and counting omitted content. Full content remains addressable
through 64 KiB segments of base64-encoded UTF-8 JSON bytes. A segment can split a
code point; reconstruction operates on bytes. Content references bind the source
version and refuse after replacement. Oversized control fields are deferred too.
If even page metadata cannot fit, the read reports a resource-limit failure.

The daemon pager limits its metadata indexes to 32 sessions and 16 MiB, with LRU
eviction; this is not a bound on all host-owned transcript memory. Resting history
loads separately enforce a 64 MiB source-file budget. Session-host read admission
allows four active reads and 32 waiting reads. The renderer independently limits
parallel reads to four, retained history to 8 MiB and a full-content detail read
to 8 MiB. These are implementation budgets, not a claim of measured total RSS.

The logical stream queues up to 64 lines. A caught-up consumer receives a burst
in order. When the queue fills, subsequent progress marks the stream dirty;
the next available pull obtains authoritative current state and sends one snapshot.
A running snapshot marks interrupted progress explicitly. A new epoch sends hello
then snapshot before any new progress, and discards the previous epoch's pending
snapshot. Cancellation or encoding failure releases the subscription.

## Consequences and evidence

History can grow beyond an initial screen without sending it all on every update.
Large text remains readable through its preview and explicit full-content read.
Consumers must handle stale references by refreshing and must not interpret a
coalesced progress gap as completed work. These controls do not guarantee a total
process-memory bound or physical-device performance.

Implementation sources:

- `packages/protocol/src/conversation-pages.ts`: shared budgets and page identity.
- `apps/daemon/src/conversations/conversation-pages.ts`: shaping, cursors and indexes.
- `apps/daemon/src/conversations/conversation-host.ts`: resting source-file reads.
- `apps/daemon/src/sessions/session-host.ts`: read admission and waiting queue.
- `apps/daemon/src/conversations/conversation-stream.ts`: queue and coalescing.
- `packages/renderer/src/chat/conversation-history.ts` and `chat-session.ts`:
  history retention, read concurrency and detail budgets.

Colocated pager tests cover gap-free navigation beyond 500 rows, append stability,
rewrites, exact segmented recovery, huge controls and advancing cursors. Stream
tests cover bursts, lag recovery, epoch ordering, interruption and cancellation.
This documentation does not substitute for the launch's broader performance,
native-device or installed-upgrade acceptance.

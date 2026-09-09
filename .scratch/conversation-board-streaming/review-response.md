# PR #98 review follow-up

## Correctness and discussion

1. Sliding history coverage now replaces overlapping rows, splitting retained ranges at known opaque cursor boundaries. Only disjoint coverage is charged to the memory budget; old visible rows and the newest baseline coexist without accumulating duplicate pinned pages. A regression advances 70 large recent snapshots while an earlier visible row stays pinned.
2. A generation change within the same session/incarnation/epoch invalidates history reads and references without applying session-restart delivery semantics. Actual incarnation/epoch changes still reset custody. Provider object-property order no longer changes row identity. Content reads use the same stable serialization across segments, so an equivalent provider reserialization cannot splice incompatible JSON together.
3. `resource-busy` identifies temporary shared-memory or compression-pool contention. Live consumers release their assembly and take the existing disconnect/retry path; permanent object-size, malformed-data and unsupported-codec failures remain terminal. Finite reads preserve the typed refusal for retry by the caller.
4. The daemon retains its four concurrent reads to bound file-read memory, with up to 32 FIFO waiters. A fifth read completes after capacity becomes available instead of immediately failing. Excess queue admission is a transient `resource-busy` refusal. Shutdown joins both running and queued reads.
5. A history window's bottom is no longer mistaken for the live tail when newer loaded rows are hidden. A pinned tail renders the newest bounded window. “Jump to latest” returns from deep history and resumes following new messages; a UI regression covers it.
6. Partial block bytes re-arm the idle timer. Blank transport heartbeats still cannot keep an abandoned assembly alive. A regression streams one block through fragments for longer than the idle timeout.
7. The constrained-link board test now waits for completion and verifies the exact final draw after checking concurrent conversation responsiveness and atomic retention. `effect` is already declared and locked; a fresh checkout must install dependencies before testing. The new `Streaming performance` PR/main workflow performs a frozen install and runs all seven gates. Its hosted result is separate from local verification.

## Simplification applied

- Procedure metadata declares object encoding once; clients advertise JSON plus object support generically and decode from content type. The server test uses an arbitrary procedure name to prove negotiation is not transcript-specific.
- Conversation sources project snapshots/progress and yield logical envelopes directly to encoding. Progress no longer reads the transcript. No intermediate JSON stringify/parse round trip remains.
- Clients decode known read refusals to the shared `ConversationReadFailure`; renderer narrowing uses that class.
- Paint/read budgets live with shared conversation limits. History rows, navigation, content references and rendered-to-source key maps update when history changes, rather than being rebuilt for every token or searched per visible row.
- The pager reuses weak facts, uses the shared record predicate, validates canonical base64url references, avoids control-field hashes when only size is needed, and indexes content keys directly.
- Shared `concatBytes` replaces repeated concatenation loops. Bounded request/response reads share a body reader. Browser/native finite object reads decode directly from bytes; content-type matching trims parameters consistently.
- Encoding chooses gzip before allocating an identity frame. Decoding reuses its UTF-8 decoder and copies record spans in bulk.
- Removed the unused line framer and its superseded tests, dead latest-stream `end`, redundant end-event catch, overwritten history metadata construction and unused exports/destructures. The native identifier validator is now `valid_stream_id`.

## Deliberately retained

- Native board and conversation slot containers retain their different ownership policies: one replacement reader per window versus independently registered pane readers. Consolidating these is optional cleanup and would warrant executable native lifecycle acceptance; the current full native test runner has the previously recorded linker limitation.
- Remote unary body reading retains its deadline, caller-abort and cancellation-failure handling. Collapsing that owner into the small bounded-body helper would erase lifecycle/error semantics; browser request/response reads are unified without changing the remote owner's contract.
- Feature-local hash/token helpers remain small local functions; unrelated context-publication and agent-credential protocols do not become dependencies of conversation paging.
- The pager still validates the complete authoritative message sequence when the provider replaces its arrays and retains a final serialized page-size check. Incremental append indexing and eliminating that final check are further performance work, not needed to meet the measured interaction budgets. Cold source parsing and original-content reserialization remain bounded but are not eliminated.

No merge or installation was performed. Physical iPad paint, memory and sealed-network acceptance remain unverified.

## Verification

Final affected suites: **1,835 passed, 45 skipped, 0 failures**, 10,615 assertions across 148 files in 86.08 seconds. This includes all seven mobile performance gates, daemon/SDK/renderer integration, shared protocol and relay coverage. Skips include unavailable Wrangler/live-provider acceptance. The new hosted workflow has not yet run as part of this local verification.

Core/UI/example TypeScript checks, dependency boundaries (576 modules), daemon runtime ownership, desktop/mobile/sidecar builds and whitespace checks pass. Native compilation with tests passes, and the 14 current UDS/request-limit tests run successfully through an isolated harness importing the actual source files and existing cached libraries. The previously documented full-native linker limitation and physical-device acceptance limits still apply.

Changed paths span the existing daemon conversations/session/transport owners, shared protocol, renderer chat/history/surface and page client, desktop/native bridge, performance fixtures and evidence. `.github/workflows/streaming-performance.yml` adds PR/main execution for the performance gates. No new dependency was added or installed locally; no open implementation question blocks this review follow-up.


## Second review: missing tool results and unary cancellation

- **P1 — tool results remain readable across page boundaries.** A result whose assistant/tool call is absent (outside the loaded page or replaced by a deferred preview) renders as a stable receipt. Loading the owning assistant folds the result into its tool entry exactly once. Regressions compose the real daemon pager and renderer controller for both a 9 KiB deferred assistant and an owner preceding 350 tool results.
- **P2 — retiring a view cancels finite reads.** The transcript client port carries an optional AbortSignal. Each controller owns its active reads and aborts them on retirement, incompatible timeline replacement or protocol termination. Detail dialogs cancel on close, reference replacement and segment change. The page client cancels response-body reading and finite object decoding. Desktop reads register before dispatch, and native cancellation shuts down the held Unix socket; window/application retirement also drains these registrations. The registry admits at most 256 outstanding native reads.
- Tests cover held page bodies, dialog replacement/unmount, caller abort, timeline replacement, finite decode cancellation, native registration/start races and blocked native reads. The mobile performance workflow now includes a repeated history/content retirement gate that checks download bytes remain unchanged after cleanup.

Changed paths for this round: daemon pager/renderer integration tests; renderer chat, detail view, shared verbs and page client; protocol client/body/finite decoder; desktop TypeScript bridge and native unary ownership; mobile performance tests; this ledger and implementation notes. No SDK authoring operation or dependency was added. No open implementation question remains; physical iPad and full native runner limitations above still apply.

Second-review verification: **2,018 passed, 45 skipped, 0 failures**, 10,979 assertions across 148 affected files (97.46 seconds), including all eight mobile performance gates. The 17 actual-source native UDS/cancellation tests pass. Core/UI/example types, dependency/runtime boundaries, desktop/mobile/sidecar builds, native compilation with tests and whitespace checks pass. Skips remain unavailable Wrangler/live-provider acceptance; the full native linker and physical-device limitations remain unchanged.

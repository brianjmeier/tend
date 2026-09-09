# Conversation paging and bounded object delivery

Implemented locally on 2026-09-09. The work replaces whole-history chat delivery with recent pages and explicit history/content reads, while retaining complete atomic board snapshots. Build identity is `0.0.1-alpha.15` so older peers cannot silently accept incompatible delivery.

## Behavior and decisions

- One shared pager supplies the stream baseline and the catalogued `sessions.transcript` reader. Default reads cover ten recent turns; older/newer reads cover up to twenty, with a 512 KiB page cap. The former 500-row authoritative-history cut is removed.
- Timeline identity includes daemon incarnation, session, epoch and generation. Stable provisional keys survive durable-ID adoption; incompatible history invalidates retained coverage and references. Late replies are fenced and stale references trigger one bounded baseline repair.
- Entries over 8 KiB receive explicit previews and versioned full-content references. Exact JSON is reachable in 64 KiB segments. Oversized current controls are explicitly read-only with full-content links, rather than being silently overwritten by placeholders.
- Renderer history uses an 8 MiB budget with a conservative six-times-wire reservation. Visible rows remain pinned; evicted coverage retains refill boundaries. Full content mounts one segment at a time, preserves UTF-8 boundaries, and traps/restores dialog focus.
- One versioned begin/block/end codec carries larger logical objects before existing sealed encryption. Raw blocks are 64 KiB; outer records are at most 128 KiB. Gzip is selected only when the complete encoded block frame is smaller. Small objects remain direct NDJSON.
- Boards remain complete opaque snapshots, including whiteboards. No entity deltas, workflow interpretation, or separate whiteboard subscription was introduced. Producers finish the active revision and retain only the newest pending revision.
- Limits include 32 MiB per board, 1 MiB queued input per consumer, separate shared 64 MiB encoder/decoder raw-buffer budgets, two daemon compression jobs and at most 32 waiting jobs. The daemon yields between compression jobs so other work can run.
- Interrupted live transfers and 30-second stalled transfers discard their assembly, retire their reader and reconnect. Complete malformed transfers, unsupported codecs and resource refusals stop automatic retries and retain the last visible board. Finite RPC decoding remains strict on truncation.
- Browser, native desktop and remote-daemon consumers decode objects once. Native board cancellation is scoped to the exact stream attempt; an old stop cannot retire its successor. Stream cleanup releases readers, subscriptions, timers and reservations.

## Initial implementation verification

- Final affected-suite run: **1,526 tests passed, 3 skipped, 0 failures**, 7,340 assertions across 125 files. This includes protocol, SDK, renderer, desktop client, daemon transport, conversations and phone suites plus supervisor, session paging and visual-fixture integration. This evidence predates the integration with newer main changes recorded below.
- Actual server transport tests prove complete atomic delivery of a board over the former 4 MiB line ceiling, negotiated compressed RPCs and typed read failures.
- Actual conversation stream and RPC share the same cursor/timeline over a synthetic 5.3 MB history; the baseline contains ten recent turns and the next read returns twenty older turns. Three session paging integration tests passed.
- All core, UI and example TypeScript checks pass. Dependency boundaries pass across 336 source modules. Desktop/mobile frontend and sidecar builds pass. Final ordinary `bun run build` and `bun run build:mobile` use an ignored local directory of links to existing packages; no dependencies were installed. Earlier checks used Vite’s `--configLoader runner` to avoid writes to the shared dependency config cache.
- Rust `cargo check --offline --no-default-features --tests` passes with `CARGO_TARGET_DIR=.cache/cargo-target` and test-only `TAURI_CONFIG='{"bundle":{"externalBin":[],"resources":[]}}'`. Fourteen UDS tests and three isolated board-slot tests executed successfully. Full Cargo test code generation encountered the duplicate `_EMBED_INFO_PLIST` symbol; this is not reported as a full native test pass.
- Browser smoke uses the real `SessionSurface` and a synthetic 130-turn fixture at `visual.html?state=conversation-pages`. Browser checks passed: earlier history preserved the old row at 48 → 47.94 pixels; a live append while reading older rows preserved both scrollTop (515.5) and row offset (-16.47); exact content advanced from bytes 0–65,536 to 65,536–131,072; timeline replacement cleared incompatible history. The fixture uses no daemon or private data.

The full-suite command is plain `bun test`, with a temporary PATH containing existing Bun/Node/bunx executables and system tools. The installed Pi executable is excluded so its live account state is never probed. Wrangler uses `--no-install`; its 38 Worker tests skip because the binary is unavailable. Broad run: **4,143 passed, 99 skipped, 2 failed, 1 unhandled error** across 323 files. It ran while the last cleanup assertion was being added: its already-loaded server module called unsubscribe twice, whereas the final idempotent implementation passes the fresh exact-once test. The other failure and associated unhandled error are the delivery-workflow UI timeout described below. The fresh combined affected-suite run above verifies the final code separately.

The delivery-workflow UI spawn test times out in the combined suite. Its entire unchanged file passes independently: 48 tests, 430 assertions. This does not constitute a green full-suite run.

## Measurement and remaining limits

The [synthetic benchmark](benchmark.md) records 5,634,927 history bytes reduced to a 22,771-byte recent page and 2,068 framed gzip bytes. These are local Bun measurements, not iPad paint or latency claims. The fairness probe collected 99 timer samples with a 20.9 ms maximum scheduling gap; it includes synchronous JSON work and does not establish a control-latency guarantee.

Cold provider history still parses a bounded whole source file (64 MiB), and each detail read serializes its referenced original JSON again. There is no retained full-content cache. Finite renderer reads now carry caller cancellation through the page response reader/decoder and the desktop registered unary socket owner. Conversation retirement, timeline replacement and detail-dialog cleanup abort pending reads; the constrained-link gate verifies that history/content downloads stop. Actual iPad memory, paint, scroll and sealed-network performance remain unverified. No additional design decision is required to review the local implementation.

## Changed paths

Runtime: `apps/daemon/src/{bootstrap,conversations,machines,sessions,transport}/`; phone gateway heartbeat contract test.
Shared contracts and SDK: `packages/protocol/src/{client,conversation-pages,bounded-response,stream-objects,wire-vocabulary}.ts`, `packages/tend/src/index.ts` and tests.
Renderer: `packages/renderer/src/{boards,chat,client,sessions}/` and tests.
Desktop: `apps/desktop/src/tauri-client.ts` and tests; `native/tend-shell/src/desktop/{mod.rs,uds.rs}`; aligned native version files.
Evidence: `tooling/benchmarks/streaming.ts`, `tooling/visual/src/` synthetic fixture, and `.scratch/conversation-board-streaming/` specification, contracts, tickets and measurements.

The implementation and behavioral performance gates are being submitted together on `codex/conversation-board-streaming`, rebased onto main at `cae5c340`. The temporary parser-limit PR #88 is already merged; bounded framed delivery supersedes its large-line workaround. No installation or daily-driver configuration changes were performed.

## PR integration verification

Rebased onto main at `cae5c340`, retaining its chat send feedback, draft recovery, desktop diagnostic carrier, reconnect lifecycle and transcript-file ownership checks. Confirmed outgoing rows retain their rendered keys when paged snapshots adopt durable IDs; content references and visible-history pins follow those keys. The native regression now exercises framed bounded conversation pages instead of the superseded whole-history line workaround.

Final combined affected run after all code changes: **1,726 passed, 3 skipped, 0 failures**, 8,835 assertions across 137 files in 59.65 seconds. It includes all seven new observable mobile performance gates and the paged outgoing-identity regression. Core/UI/example types, architecture boundaries (577 source modules), runtime ownership, desktop/mobile/sidecar builds and `git diff --check` pass. Native `cargo check --offline --no-default-features --tests` passes on the rebased code. No full repository-wide or full native test pass is claimed beyond the separately recorded evidence above. No open implementation question remains; physical-device acceptance remains unverified.

## Review follow-up

The [review response](review-response.md) records each correctness/discussion item, applied simplifications and intentionally retained optional refactors. Final follow-up verification: **1,835 tests passed, 45 skipped, 0 failures** across 148 affected files, all seven mobile performance gates included. The 14 current native UDS/request-limit tests pass in an isolated harness of the actual source. All types, dependency/runtime ownership checks and desktop/mobile/sidecar builds pass. A PR/main workflow now installs the existing locked dependencies and runs the mobile gates; hosted execution is not claimed by local evidence. No merge or installation was performed.

## Second review follow-up

Tool results without a loaded owning assistant now remain visible as stable receipts and fold once when the owner is loaded. Finite history/content reads cancel through page bodies and decoders or the desktop socket owner; detail dialog cleanup owns its read cancellation. Verification: **2,018 passed, 45 skipped, 0 failures** across 148 affected files, all eight mobile performance gates included; **17 native UDS/cancellation tests** pass. Types, boundaries, builds and native compilation with tests pass. See the [review response](review-response.md) for changed paths, decisions and retained device/native-runner limits.

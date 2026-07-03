# TDD Plan: Reimagine Tend (journal spine · live shell · bidirectional surfaces)

## Goal
Tend becomes a live projection of one durable Journal: every runtime state
change is a typed record on disk, the board never disappears and patches in
place sub-second locally (cursor-poll remotely, all fake-tested), runs are
visible causal chains, and agents talk through the UI (draws, narration, asks)
while the user answers in place through one feedback spine. Design of record:
`docs/reimagine-tend.md`. Done = slices below green under `npm run check` +
the opt-in gemma4 live loop proves the whole circle with zero paid tokens.

## Slices
- [✓] 1. Journal core — `agent/extensions/journal-core.mjs`: record schema (class event/heartbeat, actor, runId), O_APPEND JSONL segments, byte-offset cursors, bounded reads  [AFK]
- [✓] 2. Runtime emits — tend.ts + tend-runtime.mjs write journal records at every lifecycle point; runId minted at the O_EXCL claim; narration bridge from bus:record (sampled)  [AFK]
- [✓] 3. Read path — `tend journal --json --since <cursor>` CLI + Rust `tend_journal_get` (local read; remote via run_recovered); caller-or-tombstone parity rule  [AFK]
- [✓] 4. Feed source — `app/feed-source.js` snapshot+tail protocol (local Tauri-event tail, serve SSE stream, remote cursor-poll), gap-impossible resume; envelope parity locked  [AFK]
- [✓] 5. Live Floor — journal feed drives the board: heartbeats patch in place (board-reduce), event-class records debounce a quiet reload; boardSignature dies; ratchet migrated section-by-section  [AFK]
- [✓] 6. Rail + persistent shell — attention groups (Waiting on you / Working / Incoming / Recently done), Wire tail, focus pane with live rail + one-key true fullscreen; board never unmounts  [HITL]
- [✓] 7. Feedback spine — `src-tauri/src/tend_feedback.rs` per locked Spec A: authz, ledger to `.pi/review-feedback/`, one-line `tend send`, delivered:false semantics pinned  [AFK]
- [✓] 8. DSL v2 catalog — 10 blocks (section/prose/callout/code/annotated-code/diff/file-tree/html/checklist/question-form), id anchors; interactive input rendering moved to slice 9  [AFK]
- [✓] 9. Asks — question-forms render live (renderer chrome → ask-form fold → spine); ask_posted/ask_answered clear the Rail queue; focus_context intent added under the canary rule (submission is NOT an intent — registry stays navigational)  [AFK]
- [✓] 10. Code review view — diff-doc extraction DONE; panel in flight: file rail + gutter comments + diffHash-keyed drafts, send via spine, hash-bound approve/reject (snapshot/decide)  [HITL]
- [✓] 11. Review docs — `review_doc` tool DONE (publish/get/list + ask_posted journaling + skill + context prompts); Docs panel in flight over bounded file reads  [AFK]
- [✓] 12. gemma4 free loop — opt-in reachability-gated live loop (structural asserts only, never in npm run check); no provider wiring needed — pi lists ollama/gemma4 natively  [AFK]
- [✓] 13. Spatial Floor — operator-arranged context positions, persisted; pan/zoom optional; CUTTABLE (⚠️ reshapes ticket 001 P0 — Brian should confirm)  [HITL]
- [✓] 14. Runtime dedupe — extract shared .mjs cores from tend.ts/tend-runtime.mjs duplicated pair; durability tests locked green first; DROPPABLE  [AFK]

## Slices (post-review wave)
- [✓] 15. Triage rail v2 — pillar-2 rework from Brian's dev-brian screenshot review: cause-grouped Waiting (one group per failure cause with count + bulk actions, expandable), inline item actions (Open / Dismiss), ANSI/OSC sanitization of reasons, ages, context chips, smart truncation that keeps PR numbers, honest monitor tones + automation-paused notice, actionable Wire empty state  [HITL]

## Active slice
NONE — slice 15 DONE (2026-07-02, from Brian's live review). Gate 303 node /
59 bun / 212 cargo; before/after QC'd against the dev-brian scenario fixture.

### was: **15. Triage rail v2** [HITL — visual taste; QC against the exact dev-brian scenario]
Acceptance criteria:
- [ ] rail-groups v2 (pure): sanitizeReason() strips ANSI/OSC/control sequences + clamps; waiting items carry {cause, reason, at, sessionId/eventId, contextId}; groupWaitingByCause() folds items into cause groups (dead-process / conflicts / dead-letter / ask / other) with counts, newest-first; smartTruncate() keeps the distinguishing TAIL (PR numbers survive)
- [ ] renderRail v2: cause groups (header = plain-English cause + count) collapsed past 3 items, expandable; per-item: smart-truncated title (full title on hover), context chip, age, Open + Dismiss actions; per-group Dismiss-all (confirm-gated, archives via the existing close path); clicking a group highlights affected context cards on the floor
- [ ] Monitor honesty: "stopped" pill loses the ok-green tone; when monitors exist and none run, a slim automation-paused notice on the BOARD (not the session view) with a Start-all affordance
- [ ] Wire empty state says WHY it is quiet (remote runtime predates the journal → point at Set up remote)
- [ ] qc mock gains the dev-brian scenario (≥10 same-cause failed sessions + escape-garbage reasons) — screenshot before/after for Brian
Test file(s): `src/rail-groups.test.mjs` extensions (sanitize/group/truncate), scaffold pin updates, mock fixture

ALL ORIGINAL 14 SLICES DONE (2026-07-02). Final gate: 298 node / 59 bun /
212 cargo, all green. Live capstone: `npm run qc:gemma` PASS over the
completed build (real pi on gemma4, causal chain journaled, zero paid
tokens).

## Completed
### ✓ 14. Runtime dedupe (minimum viable cut)
Tests: `src/fnv-core.test.mjs` — golden vectors + tend-runtime identity lock. fnv-core.mjs behind tend-store hashText / tend-runtime hashText / review-diff-preview hashDiff. Full lifecycle dedupe DEFERRED BY DESIGN (DROPPABLE marker; wait for daily-use stability).

### ✓ 13. Spatial floor (ticket 001 reshaped — minimal honest cut)
Tests: `src/board-layout.test.mjs` — 3, scaffold pins. Drag context headings to reorder; per-profile persisted order applied at render (state-over-position). Pan/zoom deliberately out — Rail+narration deliver 001's purpose. ⚠️ Brian: confirm the reshaping.

### ✓ 9+10+11. Bidirectional surfaces (webview workstream + Rust asks)
Review panel (Spec B: drafts keyed by diffHash, spine send, hash-bound decide, double-confirmed reject), Docs panel (Spec D: bounded reads, inert render, htmlMarkup→sanitizer, diffPatch→diff-doc), interactive question-forms → ask-form → spine; focus_context intent (canary rule); ask_answered journaling clears the Rail queue. Gate green after each landing.

### ✓ 6. Rail + persistent shell
Tests: `src/rail-groups.test.mjs` — 5, bootstrap rail assertion, scaffold pins. Two-column board (canvas + 300px rail); session view keeps the rail (panel gutters right:300px); Cmd/Ctrl+Shift+F full-bleed; amber waiting badge. QC'd via /?mock=1 (screenshot shared; feed boots clean after the mock gained journal commands). Classifier = `app/rail-groups.js` (operator-taste function, flagged for Brian).

### ✓ 11 (extension half). review_doc tool
Tests: `agent/extensions/tend-review-doc.test.mjs` — 4 (publish/get/list, collected-error rejection, traversal refusal, ask_posted with republish dedupe). Skill + context prompts landed (Spec E).

### ✓ 10 (M1). diff-doc extraction
Tests: `src/diff-doc.test.mjs` — 4 incl. the identity lock; review-diff-preview re-exports.

### ✓ 12. gemma4 free loop
Tests: `src/qc-gemma-loop.test.mjs` — 4 structural (in-gate); LIVE PASS 2026-07-02 via `npm run qc:gemma` (real pi on gemma4, chain journaled, zero paid tokens). Caught+fixed 2 real bugs: tick-path event_created never journaled; getPiInvocation re-exec'd argv[1] (now PI_TEND_PI-overridable).

### ✓ 8. DSL v2 catalog
Tests: `src/view-schema-blocks.test.mjs` — 11 passing; v1 suites untouched (46+43). Ten blocks, check() hooks, data-block-id anchors; diffPatch/htmlMarkup ride as data.

### ✓ 7. Feedback spine
Tests: 10 cargo in `src-tauri/src/tend_feedback.rs`; contract+parity pins green. Ledger + tend-send delivery + fail-soft feedback_posted journal (local only).

### ✓ 5. Live Floor
Tests: `src/board-reduce.test.mjs` — 8, main-bootstrap journal-feed test, scaffold tombstones (boardSignature dead). Targeted per-card repaints; 60s exact-equality safety net; narrationLine renders.

### ✓ 4. Feed source
Tests: `src/feed-source.test.mjs` — 7, `src/feed-channel.test.mjs` — 4, transport-invoke parity +2, journal latest +1 (node), +4 cargo (tail/subscribe/serve) | commit "journal push channel"
Native tail: generation-replaced thread → tend:journal-records via the terminal EventSink seam; serve: guarded per-connection GET /journal SSE sharing JournalTail; remote: JOURNAL_SUBSCRIBE_LOCAL_ONLY (cursor-poll by design). Full gate green: 263 node / 54 bun / 195 cargo.
### ✓ 3. Read path
Tests: `src/tend-journal-read.test.mjs` — 3 passing (node), `src/parity.test.mjs` caller-or-tombstone extension, 8 cargo tests in `src-tauri/src/tend_journal.rs` | commits: 3f7cd0a (red), slice commit "journal read path"
Full gate green: 248 node / 54 bun / 191 cargo. Local = direct Rust segment reader (semantics mirrored from journal-core); remote argv pinned: `tend journal --json [--since <cursor>] --limit <n>`. Review fix: pinned command listing extended instead of an `unlisted` flag.

### ✓ 2. Runtime emits
Tests: `agent/extensions/tend-journal-emits.test.mjs` — 6 passing (bun), `src/tend-runtime-journal.test.mjs` — 3 passing (node), integration runId assertions in `tend-routing.integration.test.mjs` | commits: 93317f6 (red), 3411444 (green)
Full gate green: 237 node / 54 bun / 183 cargo. Implementation by Opus subagent, reviewed; red-spec bug found+fixed (forced dispatch does NOT bypass the retry gate — dead-letter test rewinds nextRetryAt per durability convention); runIds are pid-scoped.
### ✓ 1. Journal core
Tests: `agent/extensions/journal-core.test.mjs` — 11 passing (bun) + `src/journal-core.test.mjs` — 2 passing (node), golden vectors `src/journal-golden-vectors.json` | commit: d3a4c6b
Full gate green: 234 node / 48 bun / cargo test+check.

## Notes
- Session 2026-07-01: understand workflow (6 readers + critic) → 3-design/3-judge
  panel → synthesis locked in `docs/reimagine-tend.md`. Key judge catches baked
  into the slices: single global journal (NOT per-run files); shared core must
  be `.mjs` (goal-core.mjs precedent — tend-runtime.mjs imports node builtins
  only and can never import .ts); no SSE-over-SSH exists — remote is cursor-poll
  through invokeTend, say "sub-second locally, poll-latency remotely"; dedupe of
  the tend.ts/tend-runtime.mjs pair is last and droppable.
- Constraints (hard): gemma4:latest on ollama is the ONLY test model (no paid
  calls in tests, ever); no remote dev server — SSH parity purely via decoupled
  logic + fakes; no-build frontend; security invariants carried (inert render,
  closed intents, canonical authority, hash-bound reviews, human-gated posting);
  bun-test poisoning → extension tests use routeContextId failure injection.
- Gotchas for implementers: `bun` runs all extension `*.test.mjs` in one
  process (one hang poisons the rest); bun import cache ignores `?query` — copy
  bundles to unique filenames per load; O_APPEND single-write lines are the
  concurrency mechanism (two pi processes + CLI write concurrently); timers in
  main.js must keep `.unref()` (headless bootstrap test); ratchet test
  `src/tend-tauri-scaffold.test.mjs` must be migrated deliberately, tombstones
  preserved.
- HITL slices: 6 (shell layout taste + the "Waiting on you" classifier — a
  small pure function Brian may want to write himself), 10 (destructive reject
  UX), 13 (spatial layout taste + confirms ticket-001 reshaping).
- Workflow run ids this session (resumable): understand wf_c4315612-bef,
  design wf_fa93d42c-16d; full outputs under the session tasks dir.

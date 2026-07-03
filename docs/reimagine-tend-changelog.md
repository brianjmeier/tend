# Reimagine Tend — what changed (2026-07-02)

One-sitting summary of the reimagining. Design of record:
`docs/reimagine-tend.md`. Full slice-by-slice record with tests and commits:
`tmp/tdd-plan-tend-reimagine.md`. Everything below landed on
`claude/hopeful-franklin-8cb4c7`, gated green (298 node / 59 bun / 212 cargo)
and proven live by `npm run qc:gemma`.

## The one-line version

Tend went from *a 5-second poll of JSON files with a hidden workflow engine*
to *a live projection of one durable Journal* — every runtime state change is
a typed record on disk, the board patches in place the moment things happen,
and agents and you now talk to each other through the UI in both directions.

## What you'll see (new / changed behavior)

- **The board is live.** Session pulses, narration lines ("editing
  tend_terminal.rs · turn 6"), and monitor ticks patch individual cards
  in place — sub-second locally, poll-cadence on SSH profiles. The old
  minute-bucketed full-board repaint is gone. A flat 60s poll remains only
  as a safety net.
- **The Rail (right column, never unmounts).** Four attention groups —
  **Waiting on you** (amber: failed sessions, dead-lettered events,
  unanswered agent questions), **Working**, **Incoming**, **Recently done** —
  plus the **Wire**: a one-line tail of recent journal events (heartbeats
  collapse to a count). The statusbar shows an amber "N waiting" badge.
- **Focusing a session no longer blinds you.** The terminal is still the
  hero, but the Rail stays beside it. `Cmd/Ctrl+Shift+F` (or the HUD button)
  toggles the old true full-bleed terminal.
- **Review panel** (HUD toggle beside the shell): the focused session's
  working-tree / vs-base diffs with a file rail, line comments (drafts
  persist in localStorage keyed by the diff hash — a moved diff flags them
  stale, never rebases), **Send to agent**, and the hash-bound
  **Approve / Reject** (reject double-confirms; it restores the worktree).
- **Docs panel** (HUD toggle): agents publish structured review documents
  into their workspace (`.pi/docs/`) with the new `review_doc` tool — ten
  block types (sections, callouts, annotated code, diffs, file trees,
  sanitized HTML diagrams, checklists, question-forms). You read them
  rendered inertly, comment on any block, and **answer question-forms in
  place** — answers flow back to the agent as a durable ledger + a one-line
  prompt, and the ask clears from the Rail.
- **Drag context headings to rearrange the board.** The order persists per
  profile and carries no meaning (state-over-position). Session drag-to-move
  between contexts is unchanged.
- **Free live QC:** `npm run qc:gemma` runs the entire product loop against
  local `ollama/gemma4:latest` — monitor → event → route → a real pi session
  — asserting the journaled causal chain structurally. Opt-in, skips cleanly
  without ollama, never part of `npm run check`.

## What's underneath (architecture)

- **The Journal** — append-only JSONL segments under `~/.pi/tend/journal/`,
  written by every lifecycle transition (events created/claimed/routed/
  failed/dead-lettered, sessions created/moved/closed, circuit and scheduler
  transitions, activity heartbeats, narration, feedback, asks). Shared core
  `agent/extensions/journal-core.mjs` (zero build step, consumed by the Pi
  extension, the CLI runtime, and node tests; byte-exact golden vectors).
  Snapshot supremacy: the atomic JSON records stay the source of truth —
  the journal is a droppable delta stream.
- **Runs** — a `runId` is minted at the route-claim (`O_EXCL`) point,
  persisted on the inbox event, reused across retries, and threaded onto the
  session record and every downstream journal record: one queryable causal
  chain per loop.
- **The push channel** — a generation-replaced native tail thread emits
  `tend:journal-records` through the same event seam as terminal output;
  serve mode gets a token-guarded per-connection `GET /journal` SSE sharing
  the same reader; payload byte-parity is test-locked. Remote profiles stay
  honest cursor-polls (`tend journal --json --since <cursor>`) through the
  existing SSH ControlMaster — no SSE-over-SSH invented, everything
  fake-tested, no live remote needed anywhere.
- **The feedback spine** — `tend_session_feedback` (Rust): canonical-authority
  authz, anchored items (line ranges, doc blocks, question answers), durable
  ledger in the workspace (`.pi/review-feedback/`, symlink-guarded, streamed
  over stdin on SSH), one-line `tend send` delivery where a dead session is
  `delivered:false`, never a failure. Journals `feedback_posted` +
  `ask_answered`.
- **Surface DSL v2** — the ten review-doc blocks with per-block anchor ids
  and validation hooks; diff patches and HTML markup travel as *data* and
  render only through the shared diff core (`app/diff-doc.js`) and the
  existing sanitizer. The intent registry grew 2 → 3 (`focus_context`),
  still navigational-only.
- **New pure modules** (all node-tested, DOM-free): `feed-source` (snapshot+
  tail protocol, gap-impossible resume), `feed-channel` (per-transport
  adapter), `board-reduce` (heartbeats patch / events reload), `rail-groups`
  (the attention classifier — deliberately a small taste-tunable function),
  `ask-form`, `board-layout`, `diff-doc`, `fnv-core`.
- **Guardrails added:** every dispatch command now needs an app caller or an
  explicit tombstone (parity test); the journal record encoding is golden-
  vector-locked across bun/node/Rust.

## Bugs found and fixed along the way

- Monitor-tick events never journaled `event_created` (only the tool path
  did) — caught by the live gemma4 loop, not by unit tests.
- The extension re-exec'd `argv[1]` as the pi binary in any non-pi host —
  now overridable via `PI_TEND_PI` (the env the Rust side already honors).
- Forced dispatch was wrongly assumed to bypass the retry backoff in an early
  test spec — the durability suite's gate semantics stand.

## Deliberately NOT done (flagged decisions)

- **Ticket 001's pan/zoom canvas** — reshaped to persisted drag-to-arrange
  order. The Rail + live narration deliver the ticket's purpose ("see groups
  of agents and what they're doing"); full spatial canvas remains open if it
  earns its keep in use. ⚠️ This reshaped a P0 — confirm or reopen.
- **The full tend.ts / tend-runtime.mjs lifecycle dedupe** — deferred by
  design (highest blast radius in the repo); slice 14 shipped the FNV core
  as the first shared-.mjs cut. Revisit after the journal survives daily use.
- **Focus-pane default** (rail visible beside the terminal) — a reversible
  preference; fullscreen is one keypress if it annoys.
- The rail's "Waiting on you" rules live in `app/rail-groups.js` — a small
  pure function meant to be re-tuned to operator taste.

## Successor phase — Fractal redesign (slices 1–10, 2026-07-02)

The rail + grid projection this changelog describes was itself superseded by
the **Fractal redesign**: three fixed 100%-scale screens (Board → Island →
Session) joined by shared-element morphs, inside a 1–4 pane tiling
multiplexer, repainted onto Radix dark scales + shadcn semantic tokens. The
journal spine, feed transports, reducers, the `rail-groups` classifier (now
feeding layout, not a rail), `board-layout`, the `tend_feedback` spine, the
review/docs DSL v2, and `ask-form` all carried over untouched — new projection
only. The board-rail column and its `renderRail*`/`renderWaiting*` rendering
are ratchet-tombstoned. Full slice-by-slice record, gates, and the slice-10
capstone (340 node / 59 bun / 212 cargo; parity 55/55; live `qc:gemma` PASS on
gemma4; after-shots in `tmp/qc-shots/`) live in
`tmp/tdd-plan-tend-fractal.md` under "## Capstone record". Design of record:
`docs/proposals/fractal.md`.

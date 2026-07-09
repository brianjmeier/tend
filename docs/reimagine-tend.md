# Reimagine Tend — design of record

**Status:** locked 2026-07-01 (synthesized from a 6-reader codebase map + a
3-design / 3-judge panel; supersedes nothing — it *sequences* the locked
review-surfaces plan and reshapes tickets 001/005)
**Slice backlog:** `tmp/tdd-plan-tend-reimagine.md` (the tdd-plan file IS the tracker)

> **Projection status (2026-07-02):** the Journal, attention classifier,
> transport model, and feedback spine below remain architectural foundations.
> The standing Floor + Rail presentation was superseded by the locked
> [Fractal design](proposals/fractal.md): attention now renders as the board
> headline, per-context cause rollups, and next/previous routing inside the
> pane multiplexer. The Rail column is intentionally tombstoned; do not use
> this document alone as the current UI layout specification.

## The thesis

Tend's three pillars, verbatim from the operator:

1. **This is a frontend for workflows / agentic loops.**
2. **The user can see everything that's going on at all times.**
3. **The UI is alive — agents can change it and use it to interact with the
   user, and vice versa.**

The prototype has the *engine* for pillar 1 (monitors → inbox events → routes →
durable Pi sessions; leases, backoff, dead-letters, circuit breakers — the
best-tested code in the repo) and the *scaffolding* for pillar 3 (two hardened
inert-render pipelines, a closed intent registry). Pillar 2 has no spine at
all: everything is a 5–60 s poll of JSON files, the only push channel is
terminal bytes, focusing a session hides the whole board, and the runtime's
own telemetry (`bus:record`) dies in memory with the process.

**The one structural move:** every state change in the runtime becomes a typed
record appended to a durable **Journal**, and everything on screen becomes a
live projection of that journal. Runs (pillar 1) are a correlation-id
projection of it. "See everything" (pillar 2) is its tail on screen. Draws,
Narration, and Asks (pillar 3) are just records agents write to the same spine
the human watches — and the human's answers flow back through one feedback
spine the agents read. Total visibility isn't a dashboard bolted on; it's the
data flow.

## Core concepts

| Concept | What it is | Pillar |
|---|---|---|
| **Journal** | Append-only JSONL spine under `~/.pi/tend/journal/` (head segment + size-rotated segments). Written by a shared **`journal-core.mjs`** (goal-core.mjs pattern — consumable by both `tend.ts` and `tend-runtime.mjs` with zero build step). Every record: `{v, id, ts, class, kind, actor, contextId?, sessionId?, runId?, eventId?, data}`. **Snapshot supremacy:** the atomic JSON records stay the source of truth for *current* state; the journal is the delta stream — old segments are droppable. **Taxonomy decided at the schema, not the renderer:** `class: "event"` (claims, routes, sessions, decisions, draws, asks) vs `class: "heartbeat"` (ticks, activity pulses, narration) — heartbeats are collapsed by default everywhere they render. | 2 |
| **Run** | A correlation id minted at the moment a route claims an inbox event (the existing `O_EXCL` claim point) and stamped on every downstream record: materialization, turns, narration, feedback, review decision, dead-letter. Turns the invisible pipeline into a visible causal chain. Manual sessions and contexts stay first-class — a run is a *projection*, not a replacement for the domain model. | 1 |
| **The Floor** | The board that never unmounts. Context cards (later: operator-arranged spatial layout) patched **in place** from journal records — keyed DOM patches, no `replaceChildren` clobber, with xterm mounts and the modal focus trap declared outside the patcher's domain. The minute-bucketed `boardSignature` dies; agent Draws become the *most* live layer instead of the least. | 2 |
| **The Rail** | Attention-grouped live feed beside the Floor: **Waiting on you** (asks, pending reviews, dead-letters — pinned, amber) / **Working** / **Incoming** / **Recently done**. Grouping over recency: an agent blocked on a human decision can never be off-screen. Below it, the raw journal tail (the Wire), filterable, heartbeats collapsed. | 2 |
| **Focus pane** | Opening a session focuses it; it doesn't navigate away. The xterm terminal is the hero region — pure bytes, no chat input, no panels inside it (terminal-first, honoring the rejection ledger) — while the Rail stays live as *app chrome outside the terminal region*. One key toggles true full-bleed fullscreen (pure xterm). Explicit close remains the only thing that stops a session. | 2 |
| **Draws** | Agent-authored UI (descriptor DSL + sanitized HTML, both existing pipelines) as journal records — on screen in under a second locally. DSL grows to the v2 10-block catalog from the locked review-surfaces plan; the never-rendered input category finally renders. | 3 |
| **Asks** | "Agents ask, the user answers in place," generalized from the locked feedback spine: a `question-form` block on a card, rail entry, or doc; answering fires the closed `answer_ask` intent → `tend_session_feedback` → durable ledger (`.pi/review-feedback/`) + one-line `tend send` prompt. Durable-first, prompt-second. The Ask queue lives in "Waiting on you". | 3 |
| **Narration** | Short live status lines ("editing tend_terminal.rs · turn 6") — the `event-bus.ts` `bus:record` stream bridged into the journal as *sampled heartbeat-class* records instead of dying in memory. Rendered on agent chips and in the Wire. Already wireframed in plan.mdx. | 2+3 |
| **Intents** | The closed Rust registry grows deliberately from 2 to ~6: `open_session`, `refresh_board` + `focus_context`, `open_run`, `open_review`, `answer_ask`. Still ids + data, never command strings. **Canary rule** for any future mutating intent: it either survives full `tend_authz` strip-and-rebind cleanly or it is cut — the registry is never weakened. | 3 |

## Transport honesty (the SSH story)

The remote experience stays seamless **purely through decoupled logic + local
fakes** — the existing pattern (Transport trait, fake runners, envelope
parity) extended, never bypassed:

| Surface | Channel | Latency |
|---|---|---|
| Desktop, local profile | Rust tails the head segment → Tauri events | sub-second |
| Browser (`serve` mode) | the existing SSE channel grows a journal stream; envelope byte-parity with Tauri events stays test-locked | sub-second |
| Desktop, SSH profile | bounded cursor-polls (`tend journal --json --since <cursor>`) through `invokeTend` over the existing ControlMaster, under the existing 5-state reconnect reducer | poll cadence (5–12 s) |

**Startup attention contract (v1):** every transport first requests the same
bounded reverse-tail projection (`tend_journal_get { bootstrap: true, limit:
200 }`; remote CLI: `tend journal --bootstrap`). The response is capped at 200
records and 5 MB, ordered oldest-to-newest, and carries the cursor immediately
after the newest complete record. Forward catch-up starts from that cursor, so
an append or torn-line completion racing startup is delivered once rather than
skipped or replayed. `truncated: true` means attention older than the retained
window is intentionally not claimed; solving arbitrary-age unresolved asks
requires a separate materialized projection, not an unbounded renderer replay.
`bootstrapVersion: 1` makes older backends fail soft instead of silently
mistaking their first forward page for a recent tail.

**Say it plainly: sub-second locally, poll-latency remotely.** There is no SSE
over the SSH master today and we do not invent one — push-over-master is a
*later experiment* permitted only as `ssh -O forward` on the existing master
(never a new detached process) and only fake-tested. Reconnect re-snapshots
then resumes from the cursor, so gaps are impossible rather than unlikely.
Nothing in this design requires a live remote to develop or test against.

## The renderer

- `app/main.js` (2,647 lines) decomposes as slices touch it: `feed-source.js`
  (snapshot+tail protocol, pure), `board-patch.js` (keyed DOM patcher),
  `rail.js` (attention grouping, pure classifier + renderer), `diff-doc.js`
  (shared unified-diff view core). No build step; plain ES modules.
- The scaffold ratchet (`src/tend-tauri-scaffold.test.mjs`, the de facto UI
  spec) is migrated **section by section**, preserving every existing
  removed-feature tombstone and adding new ones: the full-screen
  board-replacing session view and the minute-bucketed signature become
  tombstones themselves.
- The qc-server `?mock=1` bridge grows a fake journal stream so the whole live
  UI is browser-QC-able with zero backend.

## Pillar-3 stack (executes the locked review-surfaces plan)

Sequenced, not redesigned — tickets 020/021/022 land as slices with their
locked security invariants intact (inert rendering, closed registries,
canonical authority, hash-bound decisions, human-gated posting):

1. **Feedback spine** (`tend_feedback.rs`) — one spine for review comments,
   doc feedback, checklist toggles, and ask answers (`source` field).
2. **DSL v2 catalog** — the 10 blocks, per-block `id` anchors, input rendering.
3. **Asks** — question-forms + `answer_ask` + the Ask queue.
4. **Code review view** — the orphaned `tend_review.rs` backend
   (`tend_session_review_snapshot`/`decide`, verified names) finally gets its
   Codex-style UI; drafts keyed by `diffHash` in localStorage; reject
   double-confirms; `STALE_REVIEW_DIFF` never auto-retries.
5. **Review docs** — `review_doc` publish/get/list extension tool validating
   with the *same* `validateDescriptors`; Docs panel reads via the existing
   bounded file commands; hostile-doc injection suite extended.

## Test & model policy

- **gemma4 is the only model in any test or QC loop.** `ollama/gemma4:latest`
  is already shipped production code (`tend_name.rs`, `tend_models.rs`). The
  free-loop harness (reshaped ticket 005): an ollama provider entry in
  `agent/models.json` + a QC context with `model: "ollama/gemma4:latest"` + an
  **opt-in** live-loop smoke (sample-source monitor → event → route → real Pi
  session on gemma4 → narration in the journal → ask → answer) that is gated
  on ollama reachability at 127.0.0.1:11434, skips cleanly when absent, makes
  **structural assertions only** (records exist, ledger written, prompt
  injected — never asserting on model prose), and **never enters `npm run
  check`**. Model flakiness must never widen the model set — fix the harness.
- Everything else extends existing test categories rather than adding new
  ones: golden-vector record encoding for the journal (the FNV pattern),
  command-registry parity extended with a **caller-or-tombstone rule** (every
  dispatch command has a frontend caller or an explicit tombstone — the
  8-orphan situation can't silently recur), headless Proxy-DOM boots driving
  synthetic journal records through pure reducers, bun extension tests with
  `routeContextId` failure injection (never real clones — bun poisoning).

## Deletions and demotions

- **Dies:** the minute-bucketed `boardSignature` (journal-cursor repaint
  replaces it); full-board `replaceChildren` (keyed patcher); poll suspension
  while a session is focused; in-memory-only `bus:record` telemetry; the
  stale "manual refresh in ⋯ menu" comment.
- **Demoted:** the pan/zoom spatial canvas (ticket 001) — the persistent
  Floor + live narration + attention Rail deliver its *purpose* (see groups
  of agents and what they're doing); operator-arranged spatial layout ships
  as a late, cuttable slice. ⚠️ This reshapes a P0 — flagged for Brian.
- **Deferred (unchanged from locked plans):** syntax highlighting,
  side-by-side diffs, board-level doc chips, doc hot-reload push, multi-user
  anything.
- **Late and droppable:** the `tend.ts` / `tend-runtime.mjs` dedupe — the
  highest-blast-radius refactor in the repo. Shared logic extracted as `.mjs`
  cores only (goal-core pattern), durability tests locked green first, and
  only after the journal has been stable in daily use.

## Decisions flagged for Brian

1. **Focus pane default** — this design makes "focused session with live Rail
   chrome" the default and true fullscreen a one-key toggle. The rejection
   ledger killed *panels inside the session view*; the Rail is app chrome
   outside the terminal region. If it feels like a relitigation in use, the
   fallback is inverting the default (full-bleed first, rail on toggle) — a
   preference, not a rework.
2. **Ticket 001 reshaping** — spatial canvas demoted from P0 to a late slice,
   as above.
3. **Attention grouping predicate** — what exactly counts as "Waiting on you"
   (asks + pending reviews + dead-letters is the v1 set) is operator taste;
   the classifier is a small pure function designed to be edited.

## Rejection ledger (inherited, still binding)

No MDX/React runtime · no browser bridge/CDP tunnels · no sidecar engines ·
no autossh · mux-hosted terminals only · no detached `ssh -fN` · no in-app
context-authoring buttons (authoring is agent-driven via terminal) · no custom
chat input or dashboard panels inside the session view · review v1 stays
unified/monospace · local-first, single operator.

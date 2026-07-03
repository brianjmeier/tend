# Proposal D (wildcard): **The Loom** — a time-woven board

**Status:** proposal, 2026-07-02. Companion mockup: `tend/tmp/proposals/wildcard.html`
(open it in a browser; static, self-contained, populated with the real dev-brian data).

---

## Thesis

Every session in Tend is already a *thread through time* — spawned by an event,
running through turns, pausing on the operator, snapping on a failure. The
current UI throws that dimension away and renders only the present tense: 14
identical boxes that say "failed" but not *when*, *together*, or *why*. The Loom
makes **time the horizontal axis of the entire board**. Each context is a
horizontal **lane**; each session is a **thread** drawn left-to-right through a
fisheye time field (14 hours ago compressed at the left, the last hour generous,
**NOW is a fixed edge on the right**). The journal is not a sidebar tail — it *is*
the geometry: every record is a mark on a thread at its timestamp. And the one
rule that dissolves the sidebar entirely: **anything unresolved rides the NOW
edge.** A thread that snapped 13 hours ago keeps a live "head chip" docked at
the right edge, tied back to the moment it broke by a dim leader line. Attention
isn't a second list beside the board — it is the right-hand column of the same
drawing. History is the field; the present is the edge; the operator reads the
weave.

This is genuinely a fourth way: A ordered everything into one stream (no
structure, no history), B densified the present into a grid (no causality),
C serialized attention into a queue (no overview). The Loom keeps *everything*
visible (pillar 2) but adds the axis the others don't have — **causality you can
see**: 8 threads that all snapped in the same 40 minutes form one visible band,
which is the actual story of the dev-brian incident ("the Pi RPC host died at
~21:00 and took the whole island with it"), a story the current board is
structurally incapable of telling.

## Layout

```
┌────────────────────────────────────────────────────────────────┬───────────────┐
│ ⌚ fisheye time axis   -14h    -8h    -4h   -2h  -1h -30m -10m ┆   NOW EDGE    │
├────────────────────────────────────────────────────────────────┤  (the dock)   │
│ BABYSIT PRS ISLAND                              14 threads     │               │
│  ╪╪╪╪╪╪╪╪══✕┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄▶│ ▩ process     │
│   braid: 8 threads, all snapped 13–14h ago       (red leaders) │   lost ×8     │
│  ════✕·workspace diverged┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄▶│ ▩ diverged ×1 │
│  ════════╌╌╌╌╌╌╌╌╌╌ 4 idle threads ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌▶│ ▩ idle ×4     │
│  ════════════◦ (1 done, fading)                                │               │
│  ‥‥‥‥‥‥‥‥‥‥ monitor ticks ‥‥‥╌╌╌ paused 2h ago ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│               │
├────────────────────────────────────────────────────────────────┤ ▶ LIVE ×1     │
│ WORKING ISLAND                                   1 thread      │  Working      │
│  ════════════════════════════════════════════════════════●━━━▶│  Island: main │
│                       "editing tend_terminal.rs · turn 6"      │  narration…   │
├────────────────────────────────────────────────────────────────┤ ⏸ AUTOMATION  │
│ THE REVIEWERS ISLAND                             1 thread      │  paused 0/2   │
│  ══════════════════◦ Review PR #2573 (done 3h)                 │  [Resume]     │
│  ‥‥‥‥‥‥‥‥‥‥‥‥‥‥‥╌╌╌╌ review queue empty ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│ ◦ DONE ×2     │
├────────────────────────────────────────────────────────────────┴───────────────┤
│ statusbar: Tend · Local        drag = scrub · dbl-click = Wire   13 waiting ·  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Anatomy:

- **Time field** (left, fluid): fisheye horizontal time scale. The last hour
  gets ~35% of the width; everything older compresses logarithmically toward
  the left edge. Faint vertical gridlines at -14h/-8h/-4h/-2h/-1h/-30m/-10m.
- **Lanes** = contexts, stacked vertically, natural height (thread count ×
  thread pitch), vertical scroll past ~5 contexts. Lane header: name + thread
  count + context-level actions. Along each lane's **baseline** runs its
  automation: monitor ticks as tiny dots at their actual tick times; a stopped
  monitor turns the rest of the baseline into a slack amber dash — you *see*
  automation die at 2h ago, not read "stopped" in a pill.
- **Threads** = sessions. A thread's body is its journal history (turn activity
  brightens it; narration renders as a caption riding the head of a live
  thread). Terminal states are glyphs at their true timestamp: ✕ break (failed),
  ◦ tie-off (closed), ◆ ask posted, ▪ event routed.
- **The NOW edge / dock** (right, fixed 320px): every *unresolved* thread
  terminates in a head chip here — this is the thread's endpoint, not a copy of
  it. Chips group by cause (reusing `groupWaitingByCause`) and by class:
  Waiting on you (amber/red/purple) → Live (green) → Automation (amber when
  paused) → Recently done (dim, capped). Identical failures **braid**: 8
  process-lost threads dock as ONE chip with ×8, bulk actions, and an expander.
- **The Wire** is no longer a standing sidebar section: double-click anywhere in
  the field and a bottom ribbon opens showing the raw journal records around
  that instant (heartbeats collapsed). Point at the geometry to query the
  journal. Live tail = the same ribbon pinned to NOW.

## Color system (on dark Slate, bg `#0f1114`)

Rule: **hue = who/what is blocked; brightness = recency.** Threads dim as they
age (the fisheye already shrinks them); only the NOW edge is ever at full
saturation. Grayscale stays the ground; these six hues are the only color.

| State | Hex | Applied to | Meaning |
|---|---|---|---|
| Live / running turn | `#34d399` | thread body + pulsing head dot + LIVE chips | an agent is working *right now* |
| Waiting on you | `#f59e0b` | idle thread tails (dashed), idle chips, paused-automation baseline + chip, statusbar count | blocked on the operator; also "automation asleep" |
| Failed | `#f87171` | ✕ break glyph, red leader dashes, failure chips + their bulk actions | a thread snapped; needs repair |
| Agent ask | `#c084fc` | ◆ diamond on thread, ask chips, answer popover | an agent posted a question (pillar 3's Ask) |
| Automation event | `#818cf8` | ▪ event marks, monitor tick dots, incoming chips | the machine acting on its own (monitor ticks, events created/routed) |
| Done / closed | `#566072` | ◦ tie-off, faded thread bodies, DONE chips | finished; fades toward the ground within hours |

Text ladder stays neutral (`#e8eaed` / `#9aa1ac` / `#6b7280`); the muted-blue
`--accent` keeps its current job (focus rings, selection) and is *not* a state.
This is a deliberate widening from today's 3 semantic colors to 6, each earning
its hue by answering "who acts next?": green=nobody, amber=you, red=you (repair),
purple=you (answer), indigo=the machine, slate=nobody ever.

## Interaction model

- **Click a head chip** → focus that session (the existing terminal-first focus
  pane, unchanged). While focused, the time field collapses to a 56px mini-strip
  at the top (threads become 1px sparklines — pillar 2 never blinks) and the
  dock stays as chrome, replacing today's focused-session Rail.
- **Click a braid chip's expander** → the lane accordions the braid into
  individual threads in place; each gets its own row + chip. Bulk actions live
  on the braid chip (`Retry all 8`, `Dismiss all 8`) → the existing close/dismiss
  commands per member.
- **Hover a thread** → tooltip: title, branch, sanitized lastError, age; its
  leader line and chip brighten (same object, both ends light up).
- **Drag horizontally in the field** → scrub/pan the time window; pinch or
  `[`/`]` adjusts the fisheye. **Double-click** → Wire ribbon at that instant.
- **Drag a head chip onto another lane** → move session between contexts
  (replaces card-to-card drag).
- **Asks (pillar 3):** ◆ on the thread at post time + a purple chip in Waiting;
  the chip opens the question-form popover; answering fires the existing
  `answer_ask` intent. **Draws:** agent-authored blocks render as cards pinned
  to their thread at draw time (history) with the latest version surfaced on
  the chip (present) — agents literally draw onto the weave the operator watches.
- **New session** → `+` on the lane header spawns a thread at the NOW edge and
  it grows leftward history from birth. `+ New context` FAB unchanged.

## How this resolves Brian's three critiques

1. **"14 stacked identical boxes is mud."** There are no boxes. 14 sessions are
   14 threads at ~10px pitch, and the 8 identical failures *physically braid*
   into one band with one chip (`×8`) — the classifier that already exists
   (`groupWaitingByCause`) becomes geometry instead of a sidebar list. Mud was
   14 boxes shouting the same sentence; the Loom shows one band, one break
   moment, one chip, one bulk action. And it adds the fact the boxes could
   never show: *they all snapped together, 13–14h ago* — which is the diagnosis.
2. **"Monochromatic — use color to explain state."** The six-hue system above
   is the whole visual language: hue answers "who acts next?", brightness
   answers "how recent?". A glance at the dock reads: red = repair, amber =
   decide, purple = answer, green = leave it alone. The dark Slate ground stays;
   color is 100% semantic and never decorative.
3. **"Sidebar redundancy — a summary of the canvas, not new info."** Deleted, by
   ontology rather than by decree. A session is rendered **exactly once**, as a
   thread whose history lives in the field and whose unresolved head docks at
   the NOW edge. The dock is not *about* the board — it is the board's right
   edge. The Wire stops being a standing column and becomes an on-demand ribbon
   you summon by pointing at a moment. Nothing on screen says anything twice.

## What gets DELETED from the current UI

- The **context-card grid** entirely: `.board-grid`, `.context-card`,
  `.session-list`, `.session-line/.session-row`, per-card monitor rows and
  board-sections, the capped-card internal scroll.
- The **Rail column**: `.board-rail`, `.rail-group*`, `.rail-item*`,
  `.board-rail-wire` as a standing surface, plus the focused-session Rail.
- The rail↔floor **highlight hop** (`.context-card.is-highlight`,
  `toggleGroupHighlight`) — pointing from a summary to the thing is obsolete
  when they are the same object.
- The **automation-notice strip** (`.automation-notice`) — paused automation is
  the slack amber baseline + one dock chip.
- Card **entrance animation ladder** and card drag-to-reorder (lane order
  reuses `board-layout.js` unchanged).
- Scaffold-ratchet entries for all of the above become **tombstones**, per the
  design-of-record migration rule.

Kept: terminal-first focus pane, statusbar, FAB, modals, dropdowns, the entire
token file as the neutral ground, `rail-groups.js` (classifier — now feeds the
dock), `board-reduce.js` (journal→patch fold — now moves thread heads),
`board-layout.js` (lane order).

## Migration sketch

New (pure, DOM-free, node-testable — same discipline as `rail-groups.js`):

- `app/loom-scale.js` — fisheye time→x mapping, tick generation, scrub state.
- `app/loom-model.js` — `(board, journalRecords, now)` → lanes/threads/braids/
  marks/dock-groups. Composes `classifyAttention` + `groupWaitingByCause`
  verbatim; braids = waiting groups with `count > BRAID_MIN` sharing a cause.

Changed:

- `app/main.js` — `renderBoard`/`renderContext` + the whole `renderRail*` /
  `renderWaiting*` family (~15 functions, lines ~480–950) replaced by
  `renderLoom(model)`: one `<svg>` per lane for thread bodies/marks/leaders
  (cheap keyed patching by thread id), DOM chips in the dock. `applyBoardData`
  and `onFeedRecords` route through `loom-model` — heartbeat-class records
  patch only a thread head + caption (no lane repaint), event-class still
  triggers the debounced reload (snapshot supremacy untouched).
- `app/styles.css` — delete card/rail blocks; add `--state-live/-wait/-fail/
  -ask/-evt/-done` tokens + lane/thread/dock/ribbon styles.
- `scripts/qc-server.mjs` — the mock journal grows a backfilled 14h tail
  (session births, breaks at real offsets, monitor ticks stopping at -2h) so
  the fisheye field is browser-QC-able with zero backend.
- `src/tend-tauri-scaffold.test.mjs` — migrate section-by-section; card grid
  and rail become tombstones; new sections lock lane/thread/dock invariants.

Unchanged: all Rust/runtime, the journal schema, intents, feed protocol.
History depth = whatever journal segments exist (snapshot supremacy: threads
with no surviving history render as short stubs growing from their first known
record — degradation is graceful and honest).

## Scaling 3 → 50 sessions

- Thread pitch auto-steps 28px → 10px → 6px as lane population grows; braiding
  means N same-cause failures cost ~1.5 rows regardless of N.
- 50 sessions across 6 contexts ≈ 6 lanes × 40–90px ≈ fits 900px with room;
  beyond that, lanes scroll vertically and the dock (grouped, capped, counted)
  never grows past ~a dozen chips because grouping is by cause, not by item.
- Quiet contexts compress: a lane with only done/idle threads collapses to a
  24px strip until something moves. Loud never crowds out quiet — the dock
  ordering (Waiting → Live → Automation → Done) is stable, not recency-churned.
- 3 sessions is *also* good: three fat threads, huge captions, the app looks
  alive instead of empty — the failure mode dashboards have at low N.

## Risks / open questions

1. **Fisheye legibility** — log-time scales are unfamiliar; ages are printed on
   chips and gridlines to compensate. Fallback: a linear "last 2h" mode toggle.
   Needs a week of daily-driver use to judge.
2. **Render cost** — 50 threads × marks in SVG is trivial, but the heartbeat
   patch path must stay surgical (head dot + caption only). The keyed-patch
   discipline from the Floor design carries over; ratchet-test it.
3. **Journal retention vs. history depth** — the field is only as deep as the
   kept segments. Decide a retention target (e.g. 48h of segments) or accept
   stub threads after rotation. Snapshot supremacy means correctness is never
   at risk — only how much story the field tells.
4. **Horizontal minimum** — below ~1100px width the field starves; likely
   answer is collapsing the dock to icons, but small-window behavior needs a
   real pass.
5. **Does "done" deserve field space at all?** Current sketch fades and drops
   tied-off threads after a few hours; maybe they should sink into a one-pixel
   sediment line instead (nice, but unproven value).
6. **Operator taste on braiding threshold** — braid at ≥3 same-cause failures?
   ≥2? Lives in `loom-model.js` as one constant, same edit-the-predicate
   philosophy as `rail-groups.js`.
7. **Relitigation check** — the dock is app chrome outside the terminal region
   (allowed); the Wire ribbon must stay outside the focused terminal region too
   or it violates the rejection ledger. Design keeps it board-mode-only.

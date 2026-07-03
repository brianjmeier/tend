# Proposal: the Heatmap — state is the layout

**Status:** proposal (drastic redesign; not a patch)
**Mockup:** `tend/tmp/proposals/heatmap.html` (self-contained, real dev-brian data)
**Relates to:** `tend/docs/reimagine-tend.md` (pillars unchanged; this replaces the
Floor-of-cards + Rail *presentation*, not the journal spine underneath it)

---

## Thesis

Tend currently groups by **container**: a context card is a box, sessions stack
inside it, and a sidebar re-summarizes the same sessions by state. On the real
dev-brian board that produces 14 near-identical gray boxes in one card, a rail
that repeats them, and zero glanceability. The fix is to invert the axis:
**group by state, not by container**. The primary surface becomes a dense,
color-coded operations board — CI-dashboard / k9s energy, Slate-dark polish —
where every session in the fleet is one compact row filed under a state band
(**Needs you / Running / Queued / Done**), color carries state at the edge of
vision, identical failures fold into one cluster with a count, and context
shrinks to a chip on the row. A wall of green means all is well; a red mass
means an incident; the shape of the color *is* the status report. Detail moves
to an on-demand inspector that shows things the board never could (full error,
run chain, terminal tail) — so the second surface earns its place by showing
**detail**, not summary. Contexts stop being layout and become a filter.

The journal/projection architecture is untouched: bands are just a different
pure fold over the same board snapshot + journal tail that `rail-groups.js`
already computes. This is a renderer revolution, not a runtime one.

## Layout

Fixed vertical stack; no floating panels, no card grid.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ PULSE STRIP   TEND ▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪  [All 16][Babysit PRs 14][Working 1]  │  48px
│               (1 cell per session)   [Reviewers 1]   ⚠ Automation 0/2 ▸Start│
├───────────────────────────────────────────────┬────────────────────────────┤
│ ── NEEDS YOU · 13 ──────────────────────────  │  INSPECTOR (on selection)  │
│  ▾ Agent process lost × 8 · Babysit PRs  [Retry all]                       │
│  ▌✕ Resolve PR #2692 conflicts   chip reason 13h│  Resolve PR #2692 conflicts│
│  ▌✕ Address requested changes on PR #2680 … 13h│  FAILED · process lost     │
│  … 6 more rows …                              │  full error (monospace)    │
│  ▌✕ Resolve PR #2721 conflicts  workspace  13h│  facts: branch/age/context │
│  ▌◐ Squash and merge PR #2684   stalled    13h│  run chain timeline        │
│  … 3 more stalled rows …                      │  terminal tail             │
│ ── RUNNING · 2 ─────────────────────────────  │  cluster note + bulk action│
│  ▌● Working Island: main   "editing …turn 6"  │  [Retry] [Open] [Dismiss]  │
│  ▌● Review PR #2573        "reading diff…"    │                            │
│ ── QUEUED · 0 ── review queue empty · automation paused ─                  │
│ ── DONE · recent ── (collapsed to one line, expandable) ─                  │
├───────────────────────────────────────────────┴────────────────────────────┤
│ WIRE  12:04:11 narration busy-pr-2692 · 12:03:58 monitor_tick …  (ticker)  │  26px
├────────────────────────────────────────────────────────────────────────────┤
│ statusbar: Local · live · 16 sessions · 13 need you · 2 running            │  34px
└────────────────────────────────────────────────────────────────────────────┘
```

- **Pulse strip (top, 48px).** The 2-second read: one small cell per session,
  colored by state, ordered by band. Plus context **filter chips** (contexts as
  filters, not containers) and the automation health chip (monitors live here,
  not in cards). Clicking a pulse cell selects that row.
- **Bands (the hero).** Fixed order — Needs you, Running, Queued, Done — so bad
  news is always physically at the top. Bands never unmount; empty bands
  collapse to a one-line header with an explanatory hint ("review queue empty ·
  automation paused"). Done is collapsed by default.
- **Clusters.** Inside Needs you, rows fold by cause using the existing
  `groupWaitingByCause` logic — 8 identical "process lost" failures render as
  one cluster header (`Agent process lost × 8 · oldest 14h · [Retry all 8]`)
  with its rows indented beneath it, expanded when it's the dominant incident,
  collapsible once triaged.
- **Inspector (right, 380px, on demand).** Zero-width until a row is selected.
  Shows *detail*: the full sanitized error, session facts, the run-chain
  timeline (monitor tick → claim → session → turns → failure — the Run
  projection finally gets a surface), a terminal tail preview, cluster
  correlation ("7 more failed with this error within 40 min"), and actions.
  `Esc` or re-click closes it. Never open on app start.
- **The Wire (bottom, 26px).** The journal tail becomes a single-line ticker
  above the status bar — full width, always moving when the system is alive
  (pillar 2/3 heartbeat), click to expand into a scrollback drawer. It stops
  being a sidebar section pretending to be secondary content.
- **Focus pane unchanged.** Clicking "Open" (or double-clicking a row) still
  enters the full terminal hero. The bands + wire stay as the chrome column the
  Rail used to occupy, same 300px slot, same reconnect rules.

### Row anatomy (28px, one line, ~50 rows per screen)

```
▌ ✕  Resolve PR #2692 conflicts   BABYSIT PRS   process lost · Recorded Pi RPC…   13h   [Retry][Open][✕]
│  │  │                            │              │                                 │      └ hover-revealed
│  │  │                            │              └ reason, muted, ellipsized       └ age, tabular nums
│  │  └ title, 13px/560, smartTruncate keeps the #number
│  └ state glyph (shape codes state redundantly with hue — colorblind-safe)
└ 3px state-colored edge bar
```

Running rows swap the reason slot for the live **narration line** ("editing
tend_terminal.rs · turn 6"), updated in place from heartbeat records.

## Color system

The current pastels (`--ok #8bef9f`, `--warn #fcd34d`, `--bad #f8a3a3`) were
tuned for tiny pills on glass; they're too washed to carry a 3px strip or a
row mass. The heatmap introduces a mid-saturation 400-weight state palette
that sits naturally on `#161617` charcoal (all ≥ 4.5:1 as text on bg) while
the rest of the UI stays exactly the neutral Slate it is today — color is
*only* spent on state, which is the original theme's covenant, kept.

| State (band) | Hex | Glyph | Meaning | Where the color goes |
|---|---|---|---|---|
| **Failed** (Needs you) | `#f87171` | ✕ | broken; agent cannot continue | edge bar + 7% row wash + glyph + band count |
| **Stalled / Ask** (Needs you) | `#fbbf24` | ◐ / ? | alive but blocked on a human | edge bar + 6% wash + glyph |
| **Running** | `#4ade80` | ● (breathing) | agent mid-turn, healthy | edge bar + 5% wash + pulsing glyph |
| **Queued / Incoming** | `#60a5fa` | ○ | claimed/routed, not yet working | edge bar + 5% wash + glyph |
| **Done** | `#8b8b93` | ✓ | closed / completed | glyph only — done rows earn no chroma |
| Automation stopped | `#fbbf24` | ⚠ | monitors paused | pulse-strip chip only |

**How much color — the decision and its why.** Three candidates were weighed:

1. *Status dot only* — what the app has now, effectively. Fails the 2-second
   test: hue on 7px dots doesn't mass; 14 failures read as texture, not
   incident.
2. *Full-row tint* — maximally scannable but at 50 rows it becomes an angry
   quilt, destroys text contrast (any tint strong enough to read pushes the
   muted-gray meta below AA), and leaves nowhere to go for hover/selection
   states.
3. **Edge bar + low-alpha wash + glyph (chosen).** The 3px bar carries the hue
   at full saturation, and because rows of the same state are *adjacent by
   construction* (state is the layout), the bars fuse into a continuous
   colored spine per band — an 8-row red spine is unmistakable from across the
   room. The ≤7% wash groups the cluster into one visual mass without moving
   background luminance enough to hurt text (still >12:1 for primary text).
   Glyph shape encodes state a second time for colorblind users. Titles and
   meta stay neutral — readability is never taxed for signal.

Selection = accent (`#6f92d6`) ring + slightly raised wash, exactly the
existing focus vocabulary; the accent stays reserved for interaction, never
state — another covenant kept.

## Interaction model

- **Click row** → inspector opens (single selection). **Esc** closes. **↑/↓**
  move selection through the visible rows across bands; **Enter** opens the
  focus pane terminal.
- **Double-click row / "Open"** → focus pane (terminal hero), unchanged.
- **Cluster header click** → expand/collapse; **Retry all N** = the existing
  bulk rail action, relocated.
- **Context chip on a row** → applies that context filter (same as clicking
  the chip in the pulse strip). Filtered state dims the pulse cells outside
  the filter rather than hiding them — the fleet never disappears (pillar 2).
- **Hover row** → actions reveal (Retry/Open/Dismiss — same intent set the
  rail items expose today; closed intent registry untouched).
- **Asks (pillar 3)** file as amber rows in Needs you; selecting one renders
  the `question-form` block *in the inspector*, answered in place through the
  existing feedback spine. Draws render as expandable rows in their context
  filter and in Done/Running as appropriate — agents mutate the board by
  writing records; the board is theirs too.
- **New session / new context** → "+" button at the right end of the pulse
  strip (replaces the FAB); with a context filter active it pre-selects that
  context.

## How it's alive (pillar 3)

- Running glyphs breathe (existing `session-pulse` keyframes, reused).
- Narration lines swap in place with a 200ms crossfade — the Running band
  visibly *thinks*.
- A state transition animates the row **moving between bands** (FLIP
  translate, ~300ms): a failure is seen leaving Running and landing at the top
  in red; a fix is seen draining the red spine. Down-band moves (e.g. running
  → done) are instant-classified but animated; up-band moves to Needs you are
  immediate and flash the edge bar twice.
- New rows enter with a slide + one edge-bar flash of their state hue.
- The Wire ticker advances on every journal record; heartbeats collapse to a
  counter glyph so the line only *scrolls* for event-class records.
- Band-residency hysteresis (min 5s in a band before moving down-band)
  prevents flapping; movement to Needs you is never delayed.

## Brian's three critiques, resolved explicitly

1. **"14 stacked identical boxes is mud."** Sessions are no longer boxes in a
   container — they're 28px rows filed by state, and the 8 identical failures
   are *one cluster line with a count* until expanded. The dev-brian board
   goes from ~2.5 screens of card-stack to one screen: 13 red/amber rows (5
   after cluster-folding), 2 green, 1 gray. Density is the feature: 50
   sessions fit on one 900px screen with room left.
2. **"Monochromatic — use color to explain state."** State gets a real
   palette (table above) applied where it masses: adjacent same-state rows
   form continuous colored spines, and the pulse strip compresses the whole
   fleet into a 16-cell heat bar. The neutral Slate base survives — color now
   *only* means state, so it explains instead of decorates.
3. **"The sidebar is redundant — a summary on the side."** The Rail is
   **deleted**. Its classifier becomes the board's own layout algorithm (the
   summary *is* the canvas now), and the side panel that remains — the
   inspector — appears only on selection and shows exclusively what the board
   doesn't: full errors, run chains, terminal tails, ask forms. No pixel on
   screen repeats another pixel.

## What gets deleted

- The context-card grid (`.context-card`, `.session-list`, `.session-row`
  stacks, per-card monitor rows, per-card "+ New session" forms).
- The Rail as a sidebar (`.board-rail`, rail groups, rail wire section, the
  rail→floor card-highlight interaction — meaningless without cards).
- Context drag-reordering (`board-layout.js`) — context order carries no
  meaning when contexts are filters. (Also finally settles the demoted
  ticket-001 spatial canvas: state-spatiality replaces position-spatiality.)
- The `automation-notice` strip (absorbed into the pulse-strip automation
  chip) and the floating `+ New context` FAB (absorbed into the pulse strip).

**Kept:** focus-pane terminal hero + fullscreen toggle, status bar (slimmed),
journal/feed-source plumbing, `board-reduce.js` patching (rows are keyed by
session id exactly as card rows were), the closed intent registry, all of
pillar-3's inert-render pipelines.

## Migration sketch

| Piece | Change |
|---|---|
| `app/rail-groups.js` | Promote → `app/board-bands.js`: `classifyAttention` generalizes to `classifyBands` (every session gets exactly one band; running/queued classification extended beyond rail semantics). `sanitizeReason`, `smartTruncate`, `groupWaitingByCause` move as-is. Pure, DOM-free, already tested. |
| `app/main.js` | Delete `renderRail`/`renderRailGroup`/`renderRailItem`/`renderWaiting*`/`renderRailWire` (~542–890) and the card path of `renderBoard`/`renderContext`/`renderSession`/`renderMonitorList` (~1393–1760). Add `renderPulseStrip`, `renderBands`, `renderRow`, `renderCluster`, `renderInspector`, `renderWireTicker`. Extract to `app/board-render.js` while at it (main.js is 4,242 lines; the reimagine doc already mandates decomposition). |
| `app/board-reduce.js` | Unchanged. Heartbeat patches hit rows by session id; `needsReload` reclassifies bands. |
| `app/board-layout.js` | Deleted; replaced by a small persisted-prefs module (band collapse state, active context filter, done-cap). |
| `app/styles.css` | New `--state-fail/-stall/-run/-queue/-done` tokens; band/row/cluster/inspector/pulse/ticker sections; `.context-card`/`.board-rail` sections removed. Pastel `--ok/--warn/--bad` stay for pills elsewhere. |
| `app/index.html` | Board region: `#board-grid` → `#pulse-strip` + `#band-list` + `#inspector` + `#wire-ticker`. |
| `src/tend-tauri-scaffold.test.mjs` | Tombstones: context-card grid, rail sidebar, card highlight, FAB, drag-reorder. New ratchet sections for bands/inspector/ticker. |
| `scripts/qc-server.mjs` | Fixture unchanged (data shape identical). The dev-brian mock becomes the canonical QC scene for the heatmap. |

Suggested slicing: (1) `board-bands.js` pure classifier + tests → (2) static
band render replacing the card grid (rail still present) → (3) inspector →
(4) delete rail, move Wire to ticker → (5) pulse strip + filters → (6) motion
(FLIP transitions, hysteresis).

## Risks / open questions

- **Loss of context-as-place.** Operators may have spatial memory of "my
  Babysit island lives left". Mitigation: context chips everywhere + filter
  chips in a stable order; if it still hurts, a per-band "group by context"
  secondary sort is cheap. Worth watching in daily-driver use before deleting
  `board-layout.js` prefs entirely.
- **Idle-running ambiguity.** A session that's `running` but idle for 13h is
  green by status while actually stalled — the classifier must demote
  activity-stale running sessions to amber Stalled (the mockup does this;
  predicate is operator taste, same as today's rail rules).
- **Where do boardSections/review queues live?** Proposed: their events file
  into Queued/Needs-you as event rows (they're journal records already). Needs
  a pass over `renderSections` consumers.
- **Color accessibility.** Hue+glyph dual coding handles the common cases;
  needs a deuteranopia screenshot check before lock (red/green edge bars are
  the classic trap — the amber/blue split helps).
- **Two live surfaces vs one.** The old design let a focused session suspend
  board work; bands + ticker + narration all animating could get noisy.
  `prefers-reduced-motion` already gates everything; consider a "calm" toggle
  that freezes the ticker.
- **Does Done deserve rows at all,** or just a count + the ticker? Cap at 8
  (today's `DEFAULT_DONE_CAP`) and collapse by default; revisit.
- **Flagged for Brian:** this hard-deletes the Rail that slice 6 just built.
  The classifier survives (it becomes the whole board), but the sidebar
  rendering work is written off — cheaper now than after more slices stack on
  it.

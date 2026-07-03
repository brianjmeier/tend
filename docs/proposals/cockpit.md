# The Cockpit — a proposal to replace the board+rail with a triage instrument

**Status:** proposal (drastic redesign, responds to Brian's 2026-07 critique)
**Mockup:** `tend/tmp/proposals/cockpit.html` (self-contained, open in any browser)
**Anchors:** the three pillars in `docs/reimagine-tend.md` are unchanged. The journal
spine, the classifier (`app/rail-groups.js`), and the reducers (`app/board-reduce.js`)
are all kept — this is a re-projection of the same data, not a new engine.

## Thesis

The operator handles **one thing at a time**; the UI should be built around that
fact instead of fighting it. Today Tend renders fourteen identical gray boxes in
a column and then summarizes them again in a sidebar — two surfaces, both wide
and shallow, neither actionable. The Cockpit inverts the shape: **one deep
surface (the Stage) showing the single item that needs the human right now,
rendered rich** — full sanitized error, session context, live tail, one-keystroke
actions — **one ordered surface (the Queue) showing what's next**, cause-folded
so eight clones of a dead-RPC failure are one card with a count and a
handle-all, and **one ambient surface (the Periphery) showing presence** — every
living session and monitor as a color-coded cell, pulsing when working, dimming
when idle. Detail, order, presence: three surfaces, three jobs, zero overlap.
Think aircraft cockpit: the artificial horizon (Stage), the checklist (Queue),
the annunciator panel (Periphery). Pillar 2 ("see everything") is satisfied by
the Periphery + Wire; pillar 1 and 3 get a dedicated place to *land* — asks and
draws render on the Stage, the richest canvas in the app, instead of inside a
cramped card stack.

## Layout

1440×900 reference. Four fixed regions:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ PERIPHERY — 64px band. Island-grouped state cells + automation chips.        │  64
├───────────────────┬──────────────────────────────────────────────────────────┤
│ QUEUE   300px     │  STAGE                                    ~1140px        │
│                   │                                                          │
│ cause groups,     │  THE one item, rendered rich:                            │
│ biggest first,    │  headline · island · age · cause chip                    │
│ Waiting-on-you    │  full sanitized reason (mono block)                      │ 764
│ pinned on top;    │  last terminal tail / narration                          │
│ j/k selection;    │  context facts (branch, workspace, PR)                   │
│ per-group         │  action row: Enter/O/R/D/A + group action (⇧R ×8)        │
│ "handle all"      │                                                          │
├───────────────────┴──────────────────────────────────────────────────────────┤
│ WIRE — 28px ticker, latest journal line; ` expands to a tail drawer          │  28
├───────────────────────────────────────────────────────────────────────────────┤
│ STATUS BAR — 36px: profile · connection · waiting/running counts · Tend      │  36
└──────────────────────────────────────────────────────────────────────────────┘
```

Proportions: Periphery ≈7%, Queue ≈21% of width, Stage ≈79%, Wire+bar ≈7%.
The Stage is the largest region in the app by a factor of ~4 — that is the point.

### The Periphery (presence, not information)

- One **cell per session**, grouped by island with a tiny island label. Cell
  color = state (table below). Running cells pulse (2s breathing); idle cells
  dim to 35% opacity. No text inside cells — presence is preattentive, read in
  the visual periphery exactly like an annunciator panel.
- **Monitors** render as small automation chips at each island group's edge:
  ▸ running (green), ⏸ paused (amber outline). When *all* automation is paused
  the band shows a single global `⏸ Automation paused — 0/2 · Resume` chip —
  this replaces the `.automation-notice` strip.
- Hover a cell → tooltip (title · state · age). Click a cell → **peeks** it on
  the Stage without consuming your queue position (Esc returns).
- Scaling: cells are 22×14px at ≤20 sessions, shrink to 10×10 dots at ≤50,
  beyond that islands collapse to a single stacked-count cell (`14 ▮` tinted by
  worst state). Island labels never disappear.

### The Queue (order, not detail)

- Fed by `classifyAttention` + `groupWaitingByCause` — **unchanged classifier**.
  Cause groups render as one card each: label, count, tone, top 3 item titles
  (smart-truncated, `#NNNN` tails preserved), `+N more`, and a group action
  (`Retry all ×8`, `Dismiss all`, `Requeue all`).
- Order: Waiting-on-you groups first (asks > failures by size > dead-letters >
  needs-a-look), then Incoming, then a capped Recently-done foot. Selection is
  a single amber-edged highlight; the selected item IS what the Stage shows.
- Scaling 0→50: groups never grow the queue past ~7 cards; item lists inside a
  group stay capped at 3 visible. Fifty waiting items ≈ five cards. Zero items
  → the queue shows a quiet "Nothing needs you" and the Stage goes All-clear.

### The Stage (detail, one item at a time)

Per item type:

| Item | Stage renders | Primary actions |
|---|---|---|
| **Failed session** | title · island · age · cause chip · full `sanitizeReason` output in a mono block · dead terminal tail (last N lines before loss) · branch/workspace/PR facts · "1 of 8 with this cause" strip | `Enter` Open terminal · `R` Retry · `D` Dismiss · `⇧R` Retry all in group |
| **Ask** | the agent's question-form (DSL v2 `question-form` block, inert-rendered) · session context · answer input focused | `A`/`Enter` Answer (fires `answer_ask` intent) · `O` Open session |
| **Dead-letter** | event payload · route that failed · retry history | `R` Requeue · `D` Discard · `O` Open route context |
| **Running (peeked)** | live narration line · live tail (read-only xterm) | `Enter` Focus session (full terminal, today's focus pane) |
| **All clear** | see below | — |

The Stage is also where **Draws** land when an agent addresses the operator —
the richest canvas instead of a card stack. Opening a session from the Stage
still enters the existing full-bleed terminal focus pane (unchanged; the
rejection ledger's terminal-first rule holds — the Stage never embeds chat).

**All-clear state (make it satisfying):** a large dim check glyph, "All clear",
then *live proof*: the count of running agents with their pulsing periphery
cells mirrored large, the last three Recently-done lines, and next scheduled
monitor tick. Emptiness reads as "everything is being handled", not "nothing
here". The periphery keeps breathing above it.

### The Wire

One 28px ticker line (newest journal record, heartbeats collapsed to a count).
`` ` `` toggles a 240px drawer with the filterable tail — the existing Wire
rendering relocated, not rewritten.

## Color system

Color is spent **only on state**, exactly one hue per meaning, tuned to sit on
the existing charcoal ladder (`--bg #161617` / cockpit stage `#0f1114`). The
current mint/amber/red trio is kept but promoted from pill-tint to primary
signal, and two hues are added (orange, blue) because the classifier already
distinguishes five causes.

| State | Token | Hex | Meaning / where |
|---|---|---|---|
| Running / alive | `--c-run` | `#34d399` | periphery pulse, running chips, all-clear proof |
| Failed — process lost | `--c-fail` | `#f87171` | periphery cell, queue card edge, stage cause chip, reason block |
| Failed — workspace | `--c-work` | `#fb923c` | distinct from process-loss: the fix is different (rebase vs retry) |
| Waiting on you (asks, stale) | `--c-ask` | `#fbbf24` | queue selection edge, ask cards, paused-automation chips |
| Incoming / routed | `--c-in` | `#60a5fa` | incoming queue foot, event chips in the Wire |
| Done / idle | `--c-idle` | `#64748b` | dimmed periphery cells, recently-done rows |
| Focus / interactive | `--accent` | `#6f92d6` | unchanged — focus rings, links, selection affordance |

Rules: backgrounds use the hue at 8–12% alpha, borders at ~35%, text/glyphs at
full. Never two state hues inside one component. `--ok/--warn/--bad` remain as
aliases so pills and legacy panels inherit.

## Interaction model

Keyboard-first; the mouse can do everything the keyboard can, nothing more.

| Key | Action |
|---|---|
| `j` / `k`, `↓` / `↑` | next / previous queue item (walks into groups) |
| `Tab` / `⇧Tab` | next / previous cause group |
| `Enter` | primary action for the staged item (Open / Answer / Requeue) |
| `o` | open session terminal (focus pane) |
| `r` / `⇧R` | retry item / retry entire cause group |
| `d` / `⇧D` | dismiss item / dismiss entire cause group |
| `a` | focus the answer input on an ask |
| `1`–`9` | peek the Nth island's first attention item |
| `` ` `` | toggle the Wire drawer |
| `Esc` | leave peek / close drawer / blur input |
| `f` | fullscreen the focused terminal (existing toggle, unchanged) |

Flow: land in the app → the worst thing is already staged → `Enter` or `r` →
the queue advances automatically to the next item → `⇧R` clears the whole
process-lost cluster in one stroke → all clear. Ten failures, four keystrokes.

## How this answers the three critiques

1. **"14 stacked boxes is mud"** — the stack is gone. Fourteen sessions become
   14 periphery cells (presence), ≤4 queue cards (order), and one rich Stage
   (detail). The eight identical failures collapse to a single card — count 8,
   one `⇧R Retry all` — because `groupWaitingByCause` already computes exactly
   this and the old UI threw it away by also rendering every raw box.
2. **"Monochromatic; use color for state"** — a real seven-hue state system
   (table above) applied where the eye actually is: periphery cells, queue card
   edges, stage chips. Color becomes the *primary* encoding of state instead of
   an 11px pill tint, while chrome stays neutral slate so the hues keep meaning.
3. **"Sidebar is redundant with the canvas"** — correct, and the fix is not a
   better sidebar: it's that no two surfaces carry the same information *type*.
   Periphery = presence only (no titles). Queue = order only (titles + counts,
   no reasons). Stage = detail only (the one place a reason, tail, or form is
   ever rendered). The rail and the card grid — the two redundant surfaces —
   are both deleted.

## What gets deleted

- `.board-grid` context-card canvas as the home surface: `.context-card`,
  `.session-list`, `.session-row`, `.session-kill`, per-card monitor rows,
  `.board-sections` — all of it. (Cards survive only conceptually as island
  groups in the Periphery.)
- `.board-rail` and everything under it: `renderRail`, `renderRailGroup`,
  `renderRailItem`, `renderWaiting*`, group→card highlight (`.is-highlight`,
  `toggleGroupHighlight`) — highlight-the-card dies because there is no card.
- `.automation-notice` strip (absorbed by the Periphery automation chip).
- The "+ New context" FAB in its current form (moves to the status bar; context
  authoring is agent-driven per the rejection ledger anyway).
- Scaffold-ratchet tombstones added for each (the migration discipline in
  `reimagine-tend.md` already prescribes this).

## What is untouched

Journal spine, feed protocol (`feed-source.js`, `feed-channel.js`),
`board-reduce.js` (its patches now drive periphery pulses + stage tail),
`rail-groups.js` classifier (gains only an ordering fn), the terminal focus
pane, all Rust/extension code, the intent registry (Stage actions reuse
`open_session`, `answer_ask`; `retry_session` is one new intent that must pass
the canary rule).

## Migration sketch

| File | Change |
|---|---|
| `app/rail-groups.js` | + `orderQueue(groups)` (priority sort) and + `primaryAction(item)` — pure, testable. Classifier predicates untouched. |
| `app/cockpit-stage.js` (new) | pure item→stage-view-model projection per type; renders via existing inert pipelines for asks/draws |
| `app/cockpit-periphery.js` (new) | pure board→cells projection (island groups, cell state, density tiering) |
| `app/main.js` | `renderBoard`/`renderRail` and friends replaced by `renderPeriphery`/`renderQueue`/`renderStage`; keyboard dispatcher added; net LOC goes **down** (the waiting/rail/highlight cluster ~400 lines dies) |
| `app/styles.css` | new `--c-*` tokens; delete card/rail sections; Stage/Queue/Periphery blocks |
| `index.html` | four-region shell replaces board-shell grid |
| `src/tend-tauri-scaffold.test.mjs` | section-by-section migration + tombstones (board grid, rail) |
| `scripts/qc-server.mjs` | fixture already exercises everything; add one `ask_posted` record so the ask Stage is QC-able |
| Rust | one new intent `retry_session` (canary rule applies); everything else reuses existing commands |

Sequencing: ship the Cockpit behind `?cockpit=1` in the qc-server first (pure
projections + static shell), run it against the dev-brian fixture, then flip
the default and delete the old surfaces in the same slice that adds their
tombstones.

## Risks / open questions

1. **Two-item juggling** — operators sometimes compare two failures. Mitigation:
   peek (`1`–`9`, click) is stateless and instant; if real use demands it, a
   split Stage is an additive change. Watch for it in daily use.
2. **Queue thrash** — new failures arriving mid-triage must not steal the Stage.
   Rule: the staged item is sticky; arrivals change queue counts and periphery
   only. Needs a "newer item waiting" nudge chip on the Stage.
3. **Retry semantics** — "Retry" for a process-lost session = re-materialize the
   run from its route? Needs a runtime answer before the `retry_session` intent
   is real; until then the group action is "Dismiss all + re-tick monitor".
4. **Periphery legibility at 50+** — dot-tier is designed but unproven; QC with
   a 60-session fixture before flipping the default.
5. **Pillar-2 purists** — "see everything" now means *presence* at a glance and
   *detail* on demand. The Wire drawer keeps the raw feed one keystroke away;
   if that feels like a loss in practice, the drawer can default open on wide
   windows.
6. **Focus-pane default interaction** — Brian's open decision #1 in
   `reimagine-tend.md` (rail beside focused terminal) becomes moot: there is no
   rail. The focused terminal keeps the Periphery band instead (64px, silent) —
   strictly less chrome than the 300px rail.

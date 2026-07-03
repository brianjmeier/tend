# The Stream — one surface, organized by attention

**Status:** proposal (drastic), 2026-07-02
**Mockup:** `tend/tmp/proposals/stream.html` (self-contained, real dev-brian data)
**Pillars:** unchanged — frontend for agentic loops · see everything at all times · the UI is alive.

## Thesis

Today Tend renders the same facts twice: a floor of container-shaped context
cards (14 identical session boxes stacked in one card) and a sidebar that
re-summarizes them. Neither surface answers the only question an operator has:
**what needs me, right now?** The Stream kills the sidebar and the card grid
together and replaces both with a single canvas laid out *by attention, not by
container*. The classifier that today feeds the Rail (`rail-groups.js
classifyAttention` + `groupWaitingByCause`) stops being a summary generator and
becomes **the layout engine of the whole app**: what needs you is biggest and
first, folded by cause into incident cards; working agents are alive tiles with
live narration; idle and done compress to one-line rows; the raw journal stays
visible as a thin Wire dock at the bottom. Contexts (islands) demote from giant
boxes to **grouping metadata** — a chip strip for filtering and automation
control, and a small chip on every row saying where it lives. Color stops being
decoration-free grayscale everywhere and becomes the state channel: red =
broken, amber = waiting on a human, green = working, blue = incoming, gray =
quiet.

## Layout spec

One scrollable canvas, three chrome strips. ~1440×900 reference; fluid.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ COMMAND STRIP  Tend · [All 16] [⚠13 Babysit PRs ⏸] [●1 Working] [Reviewers ⏸]│
│                            ⚠ Automation paused — 0/2   [Resume all]  [+ New] │
├──────────────────────────────────────────────────────────────────────────────┤
│  █ NEEDS YOU · 13                                        (band: red/amber)   │
│  ┌─ INCIDENT ─────────────────────────────────────────────────────────────┐  │
│  │ ▍Agent process lost ×8 · Babysit PRs      [Retry all 8] [Dismiss all]  │  │
│  │ ▍"Recorded Pi RPC process is no longer running." · oldest 14h          │  │
│  │ ▍ Resolve PR #2692 conflicts 13h │ Address changes on PR #2680 14h ... │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│  ┌─ Workspace diverged ×1 ─────────┐ ┌─ Waiting for direction ×4 ────────┐   │
│  │ ▍Resolve PR #2721 conflicts     │ │ ▍Update PR #2653 after review ... │   │
│  └─────────────────────────────────┘ └───────────────────────────────────┘   │
│  █ WORKING · 1                                            (band: green)      │
│  │ ● Working Island: main   ‹editing tend_terminal.rs · turn 6›  22m        │
│  █ QUIET · 2                                              (band: gray)       │
│  │ Review PR #2573 · Reviewers · idle, queue empty · 2h                     │
│  │ ✓ Land PR #2597 · Babysit PRs · merged & closed · 11h                    │
├──────────────────────────────────────────────────────────────────────────────┤
│ WIRE DOCK  14:32 event needs_review → Reviewers · 41 heartbeats · ‹narration›│
│ STATUS     Local · live · 16 sessions · 3 islands · 0/2 monitors · 13 need you│
└──────────────────────────────────────────────────────────────────────────────┘
```

**Regions, in information-hierarchy order:**

1. **NEEDS YOU** (band 1, always first, never scrolls out of first position).
   Attention items folded by cause (`groupWaitingByCause`) into **incident
   cards**, biggest cohort first. An incident card = colored edge + cause
   headline + shared reason + member rows + bulk actions. 8 identical failures
   are ONE card, not eight boxes. Asks render here as inline question-forms
   (answer in place). Sort inside a card: oldest first.
2. **WORKING** (band 2). One live tile per mid-turn session: pulsing green dot,
   title, **narration line** (mono, from heartbeat records), elapsed turn time,
   island chip. This is where "the UI is alive" is visible.
3. **INCOMING** (band 3, only when non-empty). Fresh `event_created` /
   `event_routed` records as slim blue rows — events entering the funnel.
4. **QUIET** (band 4). Idle + recently-done compress to 32px one-liners, capped
   at ~8 with "show N more". Done rows get a green ✓ glyph; idle rows a gray ◌.
5. **Command strip** (top). Island chips = the contexts: name + attention count
   badge (colored by worst state inside) + monitor glyph (⏸ paused / ▸
   running). Click = filter the Stream to that island; the chip popover holds
   monitor start/stop and "+ new session". Global automation state + Resume
   all live here, plus + New context.
6. **Wire dock** (bottom, above status line). The journal tail as a 3-line
   mono ticker, heartbeats collapsed to a count; click/⌘J expands to a
   half-height drawer with filters. The status line keeps connection profile,
   totals, and the amber "13 need you" echo.

Bands render only when non-empty. Empty app = the breathing glow + "All quiet —
3 islands idle. The Wire keeps ticking below."

## Color system — color IS state

Grayscale slate stays the ground; chroma is spent only on state. Each state has
an **edge** (4px left bar + glyph — the saturated anchor), a **text tint**, and
a **wash** (background at ≤10% alpha). Never color alone: every state also has
a glyph and a label (color-blind safe).

| State | Edge / glyph | Text tint | Wash | Meaning |
|---|---|---|---|---|
| **Failed / blocked** | `#e5484d` ✕ | `#f8a3a3` | `rgba(229,72,77,.09)` | Broken. Act to unblock. |
| **Waiting on you** | `#f5b301` ◆ | `#fcd34d` | `rgba(245,179,1,.08)` | Agent healthy, blocked on a human decision (ask, direction, review). |
| **Working** | `#30a46c` ● (pulsing) | `#8bef9f` | `rgba(48,164,108,.08)` | Mid-turn, alive now. |
| **Incoming** | `#6f92d6` ▸ | `#9db6e8` | `rgba(111,146,214,.10)` | New events entering the funnel. |
| **Idle** | `#84848b` ◌ | `#a6a6ab` | none | Alive, nothing to do. |
| **Done** | `#30a46c` ✓ on `#84848b` text | `#84848b` | none | Finished; compresses away. |

Derivation: `#f8a3a3`/`#fcd34d`/`#8bef9f` and `#6f92d6` are the existing
`--bad`/`--warn`/`--ok`/`--accent` tokens — kept as the text tints so nothing
clashes. The new **edge** values (`#e5484d`, `#f5b301`, `#30a46c`) are the
saturated anchors the current theme lacks (Radix-dark red/amber/green, tuned
for the `#0f1114` ground). Blue stays reserved for interaction (focus rings,
selection, links) *plus* the one passive meaning "incoming" — it never marks
session state. Proposed tokens: `--state-{fail,wait,work,in}-edge/-tint/-wash`.

Typography scale (Inter, tabular-nums for ages/counts):
`26/700` count-up numerals in band headers → `15/650` incident headlines →
`13/560` row titles → `11.5/400` meta → `11 mono` narration & Wire →
`10.5/700 caps +0.08em` band labels and chips.

## Interaction model

- **Open**: click any row/tile → focus pane (terminal hero, unchanged). The
  Stream collapses to a 56px **spine** on the left: one colored tick per
  attention item, so "13 need you" survives even while you're inside a
  terminal; click a tick to jump. One key (⇧F) = true full-bleed; Esc = back.
- **Triage**: hover a member row → `Open · Retry · Dismiss`; incident header →
  `Retry all N · Dismiss all` (bulk = the same `tend_session_close` /
  restart loop the rail actions use today).
- **Answer**: asks are inline question-forms inside NEEDS YOU; answering fires
  the existing `answer_ask` intent → feedback spine. No navigation.
- **Automation**: island chip popover = that island's monitors with start/stop
  + health; command strip carries the global paused banner + Resume all.
  Session creation moves to the chip popover (+ the existing FAB for contexts).
- **Filter**: click an island chip to scope the Stream; click again to clear.
  `orderContexts` drag-order now orders the chips, not cards.
- **Wire**: always ticking in the dock; expand to drawer for the filterable
  tail. Draws (agent-authored UI) render as their own Stream cards in the band
  their urgency implies (ask-bearing draws → NEEDS YOU).

## Brian's three critiques, resolved

1. **"14 stacked boxes is mud"** — the stack no longer exists. Eight identical
   failures fold into one incident card with one headline, one shared reason,
   one bulk action, and eight compact member rows. The reading cost of the
   worst real board drops from 14 boxes to 3 cards.
2. **"Monochromatic; use color to explain state"** — a six-state color ramp
   with edge/tint/wash roles; bands, edges, glyphs, chips and the status line
   all carry it. Scan the canvas: red top-left = broken, green middle = alive,
   gray bottom = ignorable. Slate stays the ground so color only ever means
   state.
3. **"Sidebar is redundant"** — deleted. The Rail's classifier *is* the canvas
   now; there is no second surface summarizing the first. Its only unique
   asset (the Wire) survives as the bottom dock; its "never off-screen"
   guarantee survives as band order + the focus-mode spine.

## What gets deleted

- The entire right Rail column: `.board-rail*`, `.rail-*` CSS (~250 lines) and
  `renderRail` / `renderRailGroup` / `renderRailItem` / `renderWaitingGroup` /
  `renderWaitingHeader` / `renderWaitingItem` / `renderWaitingActions` /
  `renderWaitingMoreToggle` / `renderWaitingDismissAll` / `renderRailWire` in
  `app/main.js` (rendering only — the pure classifier survives).
- The context-card grid as primary layout: `.board-grid` auto-fit columns,
  `.context-card` min/max-height session stacks, `.session-list` internal
  scroll, card-hover lift, `is-highlight` cross-referencing (nothing left to
  cross-reference), per-card `.context-new-session` form.
- `rail-waiting-badge` + `statusbar-summary` duplication (merged into the
  single status line), and the rail-beside-terminal session layout (replaced
  by the spine).

## Migration sketch (no build step, pure-first)

| File | Change |
|---|---|
| `app/rail-groups.js` → `app/stream-groups.js` | Extend `classifyAttention` with `idle` band + per-island rollups (counts, worst state) for chips. Pure; existing tests port. |
| `app/stream-render.js` (new) | `renderStream(bands, rollups)` — bands, incident cards, tiles, quiet rows, chips, wire dock. Replaces `renderBoard` + `renderContext` + all `renderRail*`/`renderWaiting*` in `main.js`. |
| `app/board-reduce.js` | Unchanged. `repaintContextCard(contextId)` becomes `repaintStreamRow(sessionId)` — rows are keyed by session id, so heartbeat patches get *cheaper*. |
| `app/styles.css` | Delete rail + context-card sections; add state-ramp tokens + band/incident/row/chip/dock sections. |
| `app/main.js` | Wiring only: feed → classify → renderStream; chip filter state; spine in session view. |
| `scripts/qc-server.mjs` | Grow the busy fixture to the full 14-session dev-brian shape (8 process-lost + 1 diverged + 4 waiting + 1 done). |
| `src/tend-tauri-scaffold.test.mjs` | Rail and context-grid become tombstones; new sections lock band order, folding, color-never-alone. |

Sequencing: (1) classifier extension + tests → (2) Stream render behind
`?stream=1` in qc-server → (3) flip default, tombstone the old surface →
(4) spine + chip popovers.

## Risks / open questions

- **Loss of "island as place."** Cards gave each island a home; chips are
  smaller. Mitigation: chip filter = a full-screen island view one click away;
  optional later: island swim-lanes inside each band. Needs Brian's read —
  islands-as-citizens naming suggests place identity matters.
- **Ordering within NEEDS YOU**: cohort size (current) vs age vs severity
  (failed above waiting?). v1: severity, then cohort size, then age. Operator
  taste — keep it in the pure classifier.
- **Focus-mode spine is unproven** — it replaces the live Rail beside the
  terminal with less information. Fallback: expandable spine (hover reveals
  labels).
- **Color budget**: six states is the ceiling; draws/asks must reuse the ramp,
  never mint new hues. Enforce via tokens only, no raw hex in components.
- **Where does the per-session kill ✕ live** on 32px quiet rows? Hover
  actions, same as member rows — verify hit-target size.
- **Does INCOMING earn a band** or fold into the Wire dock? Mockup omits it
  when empty; revisit with real event volume.

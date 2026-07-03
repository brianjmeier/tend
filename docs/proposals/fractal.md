# The Archipelago — the real Tend, next generation (the Fractal, v4)

**Status:** proposal 5/5, 2026-07-02 — **the founder's own concept**, developed with
conviction and with its risks stated plainly. Four revision rounds with Brian;
the trail is kept below because each correction sharpened the thesis.
**Prototype:** `tend/tmp/proposals/fractal.html` — **interactive**, not a static
mockup. Real dev-brian data, live narration, streaming terminal, working pane
multiplexer. Deep-linkable boot states via hash (`#board|session:wmain`).
**Anchors:** pillars unchanged (`docs/reimagine-tend.md`). The journal spine, the
classifier, and the reducers are kept; this is a re-projection, not a new engine.

> **v2 — grounded grid, controlled zoom (per Brian):** islands moved from
> free-floating shapes to an organized uniform grid; wheel/pan removed —
> click to dive, Esc to rise; cosmic styling stripped to the app's card
> language; minimap deleted.

> **v3 — nested boxes, no modals (per Brian):** the session close-up grew
> geometrically out of the clicked tile/slab-row instead of appearing as a
> modal; the terminal became the deepest zoom region of the session card;
> 4-level breadcrumb.

> **v4 — real screens, shared-element transitions, window multiplexer (per
> Brian: "make it more real — too deep into the analogy, not space
> efficient" + "allow this to be a window multiplexer"):** the scaled camera
> is **gone entirely**. The levels are now fixed, fully-designed, DENSE
> screens at 100 % zoom — board → island → session (the terminal *is* the
> session screen's body, real 13 px mono, dozens of live lines) — connected
> by **shared-element morphs**: the box you click flies into the next
> screen's header, ascent flies it back into its slot, so the fractal feel
> survives without funhouse parents or letterboxing. Killed: donut rings,
> size-by-population cards, neighbor peeks, giant scaled type, the void, the
> favicon 404. Added: **the workspace is a 1..4 pane tiling multiplexer** —
> any box opens in a split (⧉ hover icon or ⌘click), each pane navigates the
> hierarchy independently with its own breadcrumb, panes are live (journal
> reduces into a board pane while a terminal streams in another), attention
> routes to the focused pane and skips fires already visible in some pane.
> The prototype implements all of this. **This version reads as the real
> Tend app, next generation — not a concept piece.**

---

## Thesis (v4 form)

Every other proposal answers "overview or focus?" by building two things and
gluing them together. The Archipelago answers it with **one hierarchy and one
gesture**: the same boxes-within-boxes model — board holds islands, islands
hold sessions, sessions hold a terminal — navigated by clicking into a box
and rising back out. What v4 adds is honesty about *how* that hierarchy
renders: not as one continuously scaled world (which made every level the
wrong size), but as **fixed, dense screens** where each descent is a
shared-element transition — the clicked box visibly grows into the next
screen's header, the ascent shrinks it back. The fractal is the *navigation
model and the motion*, not a camera.

And because supervision is parallel, the workspace itself multiplexes: **you
can hold several boxes open at once** — the board beside a hot terminal, two
terminals side by side, island triage next to session detail. "See
everything, then focus" stops being a navigation trade-off; it's a layout.

## The three screens (the LOD ladder, v4)

No scale bands — three screens, one fixed type scale (12–15 px UI, 18 px
screen titles, 13 px mono), every screen obligated to use its space.

| Level | Screen | What renders | Density contract |
|---|---|---|---|
| **Board** | the whole operation | A **headline strip** — `⚠ 13 need you` as the loudest element on screen, with the cause breakdown ("8× agent process lost · 1 workspace diverged · 4 waiting for direction"), `Next fire (n)`, and the automation state + `Resume all`. Below: dense island cards — header (name + `✕9 ◆4 ⏸` count chips + session count), **one row per cause-fold** (`✕ Agent process lost ×8 · "reason" · [Retry all]`), one 27 px row per remaining session (glyph + title + note/live narration + age), machinery footer. Plus a compact `+ New context` slot. | Must beat the old board: the dev-brian island that was 14 identical boxes is now 7 information-bearing rows. ~40 facts on the default screen. |
| **Island** | one context | Header strip (title, chips, `+ New session`). Two-column body: **attention column** — the ×8 slab (reason line + 8 rows with hover actions + `Retry all 8` / `Dismiss all`), workspace-trouble group, waiting-on-you group, working/idle groups; **side column** — Machinery (monitor cards: status, circuit, dead-letters, `▸ Start`), Recently done, Recent activity (the island's journal tail, mono). Collapses to one column in a narrow pane. | Everything the classifier knows about the island on one screen; no dead margins, no double frames. |
| **Session** | one agent | Slim header (state chip + title + Retry / Retry all N / Move to ▾ / Dismiss / ⧉), one-line meta (branch · workspace · last activity · island), a one-line error or live-narration banner — and then **the terminal as the entire remaining body**: real 13 px mono, turn-by-turn history (~40+ lines), streaming live for working sessions, auto-scrolled. This is where the existing xterm focus pane mounts. | The deepest level has the *most* density in the app, not the least. No separate "terminal level" — the terminal is the session. |

**Shared-element transitions** carry the fractal feel: descent morphs the
clicked box (island card header, session row, slab row) into the destination
screen's header (~340 ms, the app's easing, state-toned border); ascent
morphs the header back into the row it came from, which flashes once and
scrolls into view. Parents don't render as blurry scenery — they compress
into **information-bearing chrome**: the pane breadcrumb (`◈ Board ▸ Babysit
PRs Island ▸ Resolve PR #2692`) and the screen's own header strip.
`prefers-reduced-motion` ⇒ plain cuts.

## The workspace is a window multiplexer

Supervision is parallel — watch one agent's live terminal *while* the board
stays visible. The workspace holds **1..4 panes** over the same hierarchy:

- **Default = one board pane.** The single-screen flow is the zero-friction
  default; multiplexing is opt-in, never a wall of empty panes.
- **Each pane is an independent navigator**: its own level (board / island /
  session), its own mini-breadcrumb, its own scroll. Click a pane to focus
  it (accent underline on its header).
- **Creating splits:** a **⧉ icon** appears on hover on every box (island
  card header, session rows, slab rows, screen headers) → opens that thing
  in a new pane; **⌘/Ctrl-click** on any box does the same. Chosen over
  drag-to-edge docking because it's one gesture, discoverable on hover, and
  doesn't collide with drag-to-move. At 4 panes the workspace is full.
- **Layouts — deterministic, no free-form windows:** 1 = full; 2 = vertical
  split; 3 = main left + two stacked right; 4 = 2×2. Closing a pane (✕ in
  its header; hidden when only one pane) redistributes space. No manual
  resizing in v4 (future: draggable dividers).
- **Panes are live:** a session pane streams narration + terminal lines; a
  board/island pane re-renders from the same store on every mutation (retry,
  dismiss, move, monitor start) — one `Retry all 8` in one pane visibly
  drains the red rows in every other pane. State colors are identical
  everywhere. A pane whose subject vanishes (dismissed, island removed)
  falls back up its own breadcrumb; a pane whose session *moves* islands
  re-roots its breadcrumb and follows it.
- **Attention routing stays global but respects the panes:** the topbar
  carries `⚠ 13 need you` at all times; `n` (next fire) navigates the
  **focused** pane — and **skips fires already visible in another pane**,
  because a fire on screen doesn't need surfacing. That is the honest
  pillar-2 win of the multiplexer: things you're watching stop being
  notifications.
- **Designed-for flows:** (1) board + one hot session terminal; (2) two
  session terminals side by side; (3) island triage left, session detail
  right. All three are two clicks from the default board.

## Color system — unchanged semantics, tighter application

Slate ground, chroma = state only, never color alone (glyph always pairs).
Fail `#f87171 ✕` · waiting `#fbbf24 ◆` · working `#34d399 ●` (breathing) ·
idle `#8b8b93 ◌` · done `#566072 ✓` (dim) · automation paused `⏸` amber.
Applied as: count chips on island headers, 15 px glyph column + tinted
left-context on rows, tinted borders on sick/alive cards, the red headline
strip, state-toned morph borders, banner strips on session screens. The
donut rings are dead — they duplicated the text counts; the counts stay.
`--accent #6f92d6` remains interaction-only (focused pane, drop target,
hover).

## Interaction model

| Input | Action |
|---|---|
| Click island card header | Dive: card morphs into the island screen header |
| Click cause-fold row | Dive to the island (the slab is the first thing on it) |
| Click session row (board, island, or slab) | Dive: row morphs into the session screen header; terminal fills the body |
| `← back` / `Esc` | Rise one level in the focused pane; the screen morphs back into the row/card it came from (flash + scroll-into-view) |
| Breadcrumb segment | Jump the pane to that level |
| **⧉ (hover) / ⌘click** | Open the box in a **new pane** (max 4) |
| Pane ✕ | Close pane; space redistributes |
| Click a pane | Focus it (keyboard target) |
| **`n` / `p`** | Next / previous fire → focused pane; skips fires visible in other panes |
| `1`–`3` | Focused pane → island N; `b`/`h`/`0` → board |
| Topbar `⚠ N need you` | Same as `n` |
| `Retry all N` / `Dismiss all` | Bulk cause actions, on the board rollup row and the island slab |
| **Drag a session row** onto another island card | Move (board screen; ghost + accent drop highlight + landing flash). Kept because on the flat dense board it's one natural gesture. The session screen also has **Move to ▾** for the same action without a board pane. |
| `Resume all` / `▸ Start` | Monitor controls, in the headline strip and machinery cards |

## The three critiques, still killed (and the v4 critique too)

1. **Mud:** the 14-box island is 7 rows, led by one `✕ Agent process lost ×8`
   rollup with a bulk action. Cause folding is now *rows*, not geometry — same
   classifier, denser answer.
2. **Monochrome:** state chips, glyph columns, tinted borders, the red
   headline. Color budget unchanged; application louder where it matters.
3. **Sidebar redundancy:** still no sidebar. The board *is* the summary; the
   topbar is one line; panes show real screens, never summaries of other
   screens.
4. **(v4) "Too deep into the analogy":** nothing scales anymore. Every pixel
   is a designed screen at 100 %; the analogy survives only where it earns
   rent — the containment model, the morphs, the breadcrumb.

## Migration — this maps *closer* to the existing codebase, concretely

v4 deleted the one thing the current codebase doesn't have (a scaled camera)
and kept the things it does:

- **The board screen ≈ the current `.board-grid` + `.context-card` CSS**,
  evolved: island cards keep the current card language; session rows are the
  current `.session-row` made denser; the machinery footer is the current
  `.monitor-row` compressed. This is a *restyle + reorder* of
  `renderBoard`/`renderContext`, not a new renderer.
- **The session screen ≈ the current focus pane**: header strip + full-bleed
  xterm. The existing terminal mount, fit addon, and HUD survive as-is; only
  the chrome around them changes.
- **Panes ≈ the existing `body.session-active` split logic generalized**:
  the current app already renders two regions (terminal + rail column); the
  pane system is that mechanism with a `grid-template` per pane count and a
  small navigator object per pane. No new rendering technology — plain
  ES-module DOM, keyed re-renders, exactly the house style.
- **Pure modules (new, DOM-free, node-testable):**
  `screen-model.js` (board/island/session view-models from board snapshot +
  classifier — golden-vector the dev-brian fixture), `pane-layout.js`
  (pane list → grid template + focus rules), `attention-route.js`
  (fire list × visible-session set → next target), `morph-rects.js`
  (source/target rect pairing). `rail-groups.js` (classifier),
  `board-reduce.js` (journal fold), `board-layout.js` (orderContexts → card
  order) are reused verbatim.
- **Deleted vs the current app:** the Rail column (classifier survives as
  the board's rollup rows + topbar count + `n`), the automation-notice strip
  (→ headline strip), the minute-signature full repaints (journal-keyed row
  patches). Scaffold-ratchet tombstones per the design-of-record rule.
- **Sequencing:** (1) `screen-model` + tests → (2) board screen behind
  `?v4=1` in qc-server → (3) session screen around the existing terminal →
  (4) morph transitions → (5) pane system → (6) flip default; tombstones.

## Honest risks

1. **Two ideas in one proposal.** Screens+morphs and the multiplexer are
   separable; if v4 must shrink, the multiplexer ships first (it's the
   bigger operator win) and morphs are polish. Stated so the scope knife has
   a line to cut on.
2. **Pane-count ergonomics.** 4 panes at 1440 px = ~700×390 each; a board
   pane at that size shows ~1 island column. Mitigations: narrow-pane
   layouts (implemented: island body collapses to one column), sane default
   of 2 panes, cap at 4. Real limit discovered in daily use.
3. **Focus discipline.** Keyboard routing to the focused pane must be
   unmissable; v4 uses an accent underline. If that's too quiet in practice,
   dim unfocused pane headers further.
4. **Live re-render churn.** Every mutation re-renders all panes; fine at
   this scale, but the real app should keep the journal-keyed row patching
   (`board-reduce.js`) so narration heartbeats touch one row, not a screen.
   The prototype already patches terminal appends surgically.
5. **Shared-element morphs across panes** (⧉ into a new pane) are visually
   coarser than in-pane morphs (layout shifts as the grid re-templates).
   Acceptable; a FLIP pass over pane rects is a known follow-up.
6. **What died with the camera:** the "one continuous surface" feeling —
   neighbors at the edges, spatial memory of the whole world. v4 bets that
   density + morphs + the multiplexer are worth more to an operator than
   continuity theater. The three earlier prototypes exist in git history if
   the bet needs revisiting.

**Against the other four, fairly:** v4 converges with the heatmap/stream on
density (rows, cause folds, a loud attention headline) — that's them being
right about altitude economics — but keeps what they don't have: islands as
*places* with their own screens and machinery, a strict containment
hierarchy with reversible, visible descent, and the multiplexer, which none
of the five (including v1–v3 of this one) offered. The Loom still owns the
time axis; its incident story ("they all snapped at 21:00") would make a
fine island-screen module here (`Recent activity` is its seed).

The bet, v4 form: the fractal was never really about zooming — it was about
**one containment model you can trust at every altitude, and the freedom to
hold more than one altitude open at once**. That's an operations tool, not
a concept piece.

---

## v4.1 — de-AI restyle (2026-07-02)

Same screens, same behavior, new skin. The brief: stop looking like generated
UI (arbitrary hex + translucent washes + tinted borders + pills + glows) by
adopting real systems, inlined so the file stays self-contained.

**What was adopted:**

- **Palette: Radix Colors, dark scales, inlined** — slate (the neutral;
  committed over sand), red, amber, green, blue. All 12 steps of each are CSS
  variables (`--slate-1..12` etc.) and are used by the book: 1–2 app
  backgrounds · 3–5 component backgrounds (rest/hover/active) · 6–8 borders
  (subtle/interactive/strong) · 9–10 solid fills · 11–12 text. Every
  `rgba()` wash and ad-hoc hex is gone.
- **Component language: shadcn conventions** (no React, just the visual
  system) — semantic tokens (`--background --card --muted --border
  --foreground --muted-foreground --primary --destructive --ring --radius`);
  radius 6px on cards/buttons, 4px on chips, **no pills**; button variants:
  primary = solid slate-12 on slate-1, secondary = slate-3 bg + slate-7
  border, ghost = bare with slate-4 hover, destructive = red-11 label with
  red-3/red-7 hover (outline-destructive — solid red-9 is reserved so the
  "N need you" chip stays the loudest red on screen); badges are bordered
  4px chips (color-3 bg / color-7 border / color-11 text).
- **Type: native macOS stack** — `-apple-system/system-ui` for UI,
  `ui-monospace/SF Mono/Menlo` for terminal + narration + timestamps.
  11/12/13px UI core, 15px screen titles max, weights 400/500/600 only,
  `font-variant-numeric: tabular-nums` inherited from `:root` so every
  count/age/timestamp is tabular.

**Rules now in force (future work must follow):**

1. State color appears where state IS — status glyph/dot, a 2px left edge
   bar (cause rows, the failure slab), a count chip, one banner. Never as
   ambient tint on whole containers, never as tinted container borders.
2. No glows, no colored shadows. One elevation shadow (`0 8px 24px
   rgba(0,0,0,.4)`) only on topmost flying layers: menu, morph, drag ghost.
   Hover = background shift (slate-3 → slate-4), never glow. Land feedback
   = brief slate-5 background flash, not a ring pulse.
3. Hierarchy by separators and alignment, not boxes: island-screen groups
   and sidebar sections are micro-label (11px/600/uppercase/+0.02em) +
   1px slate-6 hairline, flat on the background. The cause-fold slab is the
   one bordered object on that screen, so it reads as the anomaly.
4. Focus is visible: `:focus-visible` ring in blue-8; the focused pane's
   header carries a blue-8 underline only when ≥2 panes are open.
5. Glyph set stays ✕ ◆ ● ◌ ✓ ▸ ◈ ⧉ plus 6px state dots; no emoji-prone
   glyphs (⚠ ⚙ ⏸ were removed — dots + words replaced them).

JS behavior is byte-identical except for markup strings that swapped those
glyphs for `.dot` spans / plain words. Verified in Chrome at 1440×900:
board, island, session, and board+terminal split; interactions (dive, rise,
n/1–3 keys, ⌘click split, retry-all, Move menu) exercised with zero console
errors and zero external requests.

## v4.2 — morph choreography fix (2026-07-02)

Brian: the opening animation was funky — the destination header appeared
(and finished growing) before the flying box reached it, so two motions
competed. Now the transition is FLIP-shaped, one motion at a time:

1. On descent/split, the clicked box grows into the WHOLE pane (`.morph.grow`
   — solid --card fill, destination title riding top-left at screen-title
   size), while the entire destination screen is held invisible (`.m-hold`).
   The morph LANDS (transitionend on left/top, 400ms fallback), then the
   screen reveals inside it (`.hero-in`, 160ms) and the flyer fades.
   Container first, contents second — nothing of the new screen exists
   before the box that becomes it has arrived.
2. On ascent, the hold applies to the destination row instead: scroll first
   (so the flyer targets the row's real position), fly hero→row, land,
   reveal + slate-5 flash.
3. Reduced motion: no holds, no flights — instant swap, unchanged.

Verified mid-flight and post-land on all three paths (island dive, session
dive, rise): destination screen/row at `opacity: 0` with exactly one
`.morph` airborne mid-flight; the flyer's landed rect measures exactly the
pane body on descent; revealed with zero airborne morphs and no lingering
hold class after landing.

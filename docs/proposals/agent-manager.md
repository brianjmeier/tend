# Agent Manager — Cursor-3-style sidebar + tiled canvas (ticket 024)

**Status:** proposal, 2026-07-03 — awaiting Brian's approval before any app code.

> **r1 (per Brian):** tiles host *full islands*, not a mini-board summary
> widget — the tiled layout serves both agent conversations and whole islands,
> which is exactly why it builds on the multiplexer. A tile's subject is a
> `screen-model` state (`{level, islandId, sessionId}`); the island tile IS
> the island screen re-hosted, collapsing to one column when narrow.
**Prototype:** `tend/docs/proposals/agent-manager.html` — inert mock, live theme
switcher (Slate / Porcelain / Graphite), sidebar + 3-tile canvas + drag mock.
**Reference board:** `tend/tmp/024-reference-board/` — 13 curated screenshots of
Cursor 3's Agents Window + `notes.md` with sampled palettes and token proposals.
**Anchors:** journal spine, classifier, reducers, and the pane multiplexer are
kept; this re-projects navigation, it does not touch the engine.

## Thesis

The fractal (v4.2, shipped) answered "overview or focus?" with one hierarchy
and one gesture: screens connected by morphs, multiplexed into panes. It
works — but the overview lives *inside* the navigation: to see everything you
must be at the board screen, and every descent trades the summary away unless
you spend a pane on it.

Cursor 3's Agents Window resolves the same tension differently, and — having
watched it in motion on the reference board — more honestly for an
agent-manager: **the summary is a permanent sidebar; the workspace is free.**
Every agent in one list, grouped by repo, status at a glance, and the canvas
next to it is nothing but tiles you arranged. Navigation stops being a place
you go and becomes a thing you *grab*: drag a session in, it's a pane.

Tend's mapping is nearly 1:1 (their repo group = our island; their agent row =
our session; their transport picker = our profile machinery; their tiled
layout = our `pane-layout.js`). The fractal's own critique #3 ("no sidebar —
the board *is* the summary") is the one thing this proposal reverses, with the
justification the fractal itself supplied: once the workspace is a
multiplexer, the board-as-screen competes for pane space with the work. The
summary must live outside the tiling for the tiling to be free.

## What survives, what retires (the fractal audit)

The fractal work is recent and shipped; this is reuse, not demolition.
Verified against `app/main.js` (5,460 lines) and the core modules 2026-07-03.

**Survives as-is (core, no changes):**

- `pane-layout.js` — the multiplexer IS the canvas. `createWorkspace` /
  `addPane` (cap 4) / `closePane` / `focusPane` / `layoutFor(n)` all keep
  their contracts; the canvas renders the same grid keys ("full", "vertical",
  "main-stacked", "grid").
- `board-reduce.js` (journal → `{contexts:[{id,name,sessions,monitors,…}]}`),
  `rail-groups.js` (`classifyAttention` → waiting/working/incoming/done),
  `attention-route.js` (`nextFire`/`prevFire`) — the sidebar is a *new
  projection of the same state*: rows from board-reduce, dots and ordering
  from the classifier, `n`/`p` routing unchanged (fires route to the focused
  tile; fires visible in some tile are skipped — same rule as today).
- `feed-channel.js` / `feed-source.js` — live row updates ride the existing
  snapshot+tail protocol untouched.
- Terminal machinery — xterm registry (`paneId → {term, fitAddon, …}`),
  attach flow via `tend_session_terminal_attach`, shell toggle. The session
  tile's body is the existing terminal mount.
- `view-schema.js` / `view-html.js` / `view-markup.js` and the review + docs
  panels (tickets 021/022's spine) — they become tile *bodies* instead of
  session-screen side panels.
- Transport machinery — `transport-profile.js` (`isRemoteProfile`,
  `profileLabel`), `transport-state.js` status — this is exactly the data the
  per-row transport badge needs; no new backend.
- New-session CTA logic, draft ledger, authz/session-files/upload — untouched.

**Survives with extension (core, pure additions):**

- `screen-model.js` — pane subjects stay `{level, islandId, sessionId}`;
  `reconcile` (subject vanishes → fall back) is reused per tile verbatim.
  Hash deep-links keep working (`#session:isl/sess` = "open in focused
  tile"). New: a small `sidebar-model.js` (or extension here) for grouping/
  ordering/collapse — pure, golden-vectored on the dev-brian fixture.
- `pane-layout.js` — add pure `serializeWorkspace(ws)` /
  `restoreWorkspace(json, board)` (validate cap, drop dangling subjects,
  re-anchor focus). Core decides what a valid restored layout *is*; the
  renderer only stores the bytes (see Persistence).

**Retires:**

- **Screen-morph navigation as the primary gesture.** The board→island→
  session shared-element flights (`morph-rects.js`, `runMorph`, `.morph` /
  `.m-hold` / `.hero-in`, ~lines 65–164 + descent/ascent wiring) stop being
  how you move. Clicking a sidebar row opens/focuses a tile — a cut, not a
  flight. `morph-rects.js` stays in core (it is pure and tested) and the
  flyer may be *reused* for one thing: the drag-drop landing flash, flying
  the dropped row into its new tile header. If that lands poorly, delete the
  wiring and tombstone it per the design-of-record rule.
- **The board as a full screen.** The headline strip ("N need you" + cause
  breakdown + Resume all) moves into the sidebar: rollup button at top,
  automation state in the footer. The dense island cards become the island
  island *tile* (the full island screen as a pane subject). Nothing the
  board showed disappears; it stops being a
  destination.
- **Screen-hash as the *only* boot state.** Layout persistence (below)
  supersedes it for arrangement; the hash remains a deep-link into the
  focused tile so existing links and the qc-server flows keep working.
- **Primary-pane privilege.** Today p1 owns live navigation + the terminal
  and panes 2–4 are read-only projections. In the agent manager every tile
  is live for its type; the terminal-per-tile question is the one real
  engineering risk (see Risks).

## Sidebar spec

- **Grouping:** island → sessions, in `board-layout.js` order (reused). One
  list covers local + every SSH profile (transport is a row badge, never a
  separate screen — the unified-inbox move from Cursor's board).
- **Row anatomy** (30px, three columns): state glyph `✕ ◆ ● ◌ ✓` in the
  house colors · title (13px/500, ellipsized) over a live narration line
  (11px mono, from the journal feed — the row IS the agent card, Tend-sized)
  · right meta: age + `ssh:name` badge when `isRemoteProfile`.
- **Ordering inside an island:** classifier order — waiting/failed first,
  then working, idle, done (capped). Stable within a class (no row shuffling
  on heartbeats; journal-keyed patches only touch the changed row).
- **Cause folds:** an island with a folded failure class shows the fractal's
  rollup row (`✕ Agent process lost ×2 · Retry all`) above its rows — same
  classifier output, same bulk actions.
- **Island header:** name + count chips (`✕n ◆n ●n` + total) + collapse
  chevron. Collapsed islands keep their chips (the anomaly stays loud).
- **Top:** `◈ Tend` + `New session ⌘N`. Below: the red `N need you` rollup
  (click = `nextFire` into the focused tile).
- **Footer:** automation state + next fire (the old automation-notice strip,
  compressed) + settings/theme entry.
- **Empty states:** island with no sessions → one muted row (`no sessions —
  ⌘N to start`); no islands at all → sidebar shows the New-context slot.
- **Keyboard:** `↑/↓` move row focus, `→/←` expand/collapse island, `↵` open
  in focused tile, `⌘↵` open as new tile, `n`/`p` attention routing,
  `1–4` focus tile N. All focus states use the existing `--ring` rules.

## Canvas spec

- **Model:** the existing workspace (`pane-layout.js`), cap 4, deterministic
  grids via `layoutFor(n)`. Gutters are `--tile-gap` gaps of canvas color —
  gaps, not borders (reference-board rule).
- **Tile types** (one subject per tile — a subject is a `screen-model`
  state, so tiles host anything the hierarchy has; no bespoke tile widgets):
  1. **Session pane** — slim header (state dot · title · island crumb ·
     ⤢ ⧉ ✕) + the existing terminal body + HUD. The deepest-density rule
     from the fractal carries over unchanged.
  2. **Island** — the *full island screen* re-hosted as a pane subject:
     attention column (cause-fold slab, waiting/working groups) + side
     column (machinery, recently done, activity tail), collapsing to one
     column in narrow tiles — the fractal's narrow-pane layout, reused.
     Rows inside it behave like sidebar rows (click = open session tile,
     honoring the tile's own navigation like today's panes).
  3. **Review / DSL surface** — the ticket-021/022 surfaces (diff cards,
     doc blocks, question forms) as a tile body; approve/comment actions
     ride the existing feedback spine.
  4. *(free)* **New-session tile** — the CTA form as a tile, Cursor-style
     (`repo ▾ · transport ▾ · branch` above a composer). Optional slice.
- **Drag:** sidebar row / island header → canvas. Drop on empty gutter or
  tile edge = split there (`addPane` + `setPaneScreen`); drop on a tile body
  = replace that tile's subject. Drag between tiles rearranges (swap pane
  order). Affordance: `⠿` grip on tile headers, whole-row drag from the
  sidebar with a ghost + dashed `--accent` drop zone (mocked in the
  prototype). ⧉ and ⌘-click stay as the no-drag path — keyboard parity.
- **Expand-to-focus:** ⤢ (or `⌘↵`) zooms a tile to "full" while remembering
  the arrangement; ⤢/Esc restores. This is `layoutFor(1)` + a saved
  workspace, not new layout math.
- **Close/park:** ✕ closes (space redistributes, existing `closePane`).
  Closing a session tile never touches the session itself — parked sessions
  live in the sidebar; the canvas is view state only.
- **Persistence:** arrangements persist across restarts (Cursor parity).
  Split: **core decides the shape** — `serializeWorkspace` /
  `restoreWorkspace(json, board)` in `pane-layout.js` (pure, vendored,
  golden-vectored: cap enforcement, dangling-subject fallback via
  `screen-model.reconcile`) — **renderer owns the medium**: localStorage
  keyed per profile (`tend.workspace.<profileKey>`), exactly the
  `tend.transportProfiles` / draft-ledger precedent. No new backend state;
  serve mode degrades to per-browser layouts for free.

## Theme spec

Three tokenized themes; switching = swapping the value set behind the same
semantic names (`data-theme` on `:root`). Full token tables + sampled values
in `tend/tmp/024-reference-board/notes.md`; live in the prototype.

1. **Slate** (default) — the current v4.1 Radix dark-slate block, unchanged.
2. **Porcelain** (light, from the board) — Radix light slate + the sampled
   warm anchors (canvas `#f3f1f1`, panes `#fcfcfc`, hairlines `#dadada`,
   sidebar one step darker). Terminals stay dark (`--term-bg` keeps a slate
   well — mono on light is a different product).
3. **Graphite** (neutral dark, from the board's editor chrome) — `#181818`
   ground, no blue cast; for people who find slate's tint too cool.

New shared tokens: `--radius-lg: 10px` (tiles/composer), `--tile-gap: 8px`,
`--sidebar-bg` (per theme). v4.1 rules stay in force verbatim (chroma only
where state is; no washes/glows/pills; hairline hierarchy; `--accent`
interaction-only). Switcher: settings menu in the sidebar footer + `⌘T`
cycle; persisted next to the profile store.

## Step-3 slices (per ticket, each shippable)

1. Token/theming rig (`data-theme` + porcelain + graphite value sets, ⌘T).
2. Sidebar read-only (board-reduce + classifyAttention projections; no drag).
3. Canvas tiles hosting the existing multiplexer (session/island/review
   tile types; sidebar click opens tiles; morph nav retired behind it).
4. Drag from sidebar + between tiles.
5. Layout persistence (core serialize/restore + renderer store).
6. Keybindings polish + expand-to-focus.
7. Retire dead fractal chrome (board screen shell, morph wiring if the
   landing-flash reuse didn't earn it) — scaffold-ratchet tombstones.

QC per slice: `node scripts/qc-server.mjs` + `/?mock=1` + screenshots, the
fractal design-QA flow. Gate: `npm run check` green; boundary ratchet and
vendor-sync untouched-or-shrinking (new pure logic lands in
`packages/core/src/` with byte-identical `app/vendor/core/` mirrors added to
MIRRORS in `packages/core/test/vendor-sync.test.mjs`).

## Honest risks

1. **Terminal-per-tile.** Today one live agent terminal exists (p1 owns it;
   other panes are read-only projections). Two session tiles with two live
   PTY attaches is real work in the attach/registry path (the registry is
   already `paneId`-keyed, which helps) and real memory. Mitigation: slice 3
   ships with one live terminal at a time (focused session tile is live,
   unfocused session tiles show the journal tail exactly like today's
   secondary panes); concurrent PTYs become their own slice with the Rust
   side consulted.
2. **Sidebar reflow churn.** Live narration lines under every row could make
   the sidebar shimmer. Rule: journal-keyed row patches only (the fractal
   already learned this); narration text updates in place, rows never
   reorder on heartbeat, only on classifier state change.
3. **Density regression vs the board screen.** The board showed ~40 facts;
   a 268px sidebar shows fewer per row. Countermeasures: count chips on
   island headers, cause folds, and the full island tile one drag
   away. If daily use misses the board, it can return as a "board tile"
   type — the tile model absorbs it, which is the point of the free canvas.
4. **Drag discoverability + a11y.** Drag is the marquee gesture but never
   the only path: ⧉, ⌘-click, ↵/⌘↵ all survive. Drop targets use the
   existing accent language.
5. **Two owners of `app/main.js`/`app/styles.css`.** Tickets 021/022 share
   these files; per the ticket header, ONE owner at a time — sequence with
   whatever review-surfaces work is in flight before slice 2 touches main.js.

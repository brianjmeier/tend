# Elements — one collection, two surfaces (home vs. view)

**Status:** approved by Brian 2026-07-06 (this conversation is the approval);
implementation ticket 025.
**Supersedes:** the board-level parts of ticket 001 (spatial place-cards,
`readingOrder`-derived sidebar order, board-as-tile invariant) and the
roster-sidebar framing of ticket 024. The pane multiplexer, sidebar rendering
machinery, classifier/feeds, and context-screen internals all survive.

## Thesis

Ticket 024 made the sidebar an index of everything; ticket 001 made the canvas
a map of everything. Both surfaces enumerate the collection, so every context
renders twice — the duplication Brian flagged. Neither ticket had the actual
model:

**One collection of elements, two containers, and a separation between where an
element LIVES and where you're LOOKING at it.**

- An **element** is a full view of something: a *context overview* (sessions,
  monitors, board sections, new-session CTA) or an *isolated session terminal*.
- Every element has a **home**, chosen by the operator: the **sidebar**
  (compact handle) or the **canvas** (tile in the persistent arrangement).
  Homes change ONLY on an explicit drag between surfaces. This is what
  persists; opening and closing views never touches anyone's home — the
  sidebar never rebuilds underneath you.
- **Clicking never moves anything** — it opens a **transient view** on the
  canvas (macOS-Dock model: the handle stays put with an open-dot; VS Code
  preview-tab model: one reusable transient slot, promoted on real
  interaction).
- A container element may **mention** other entities (a context overview lists
  its sessions as rows) — a mention is a pointer (click = summon the
  element), never a second view.

**The no-duplication invariant: content renders at most once.** While an
element is open on the canvas, its sidebar handle collapses to a stub (state
glyph + name + open-dot; body suppressed). Handles and mentions are pointers;
only the canvas renders views.

**Elements are never lost.** Contexts are always reachable (sidebar-homed by
default; membership is derived — see model). Sessions without a pinned home
are reachable through their context's mentions.

## The model (core: `element-homes.js`)

Subjects reuse `screen-model` states. `{level:"board"}` retires; a new
`{level:"empty"}` subject is legal (the composer/empty tile — see Canvas).

```
elementKey({level:"context", contextId}) = "context:<id>"
elementKey({level:"session", sessionId})  = "session:<id>"   // context crumb irrelevant to identity
elementKey(empty | null)                  = null
```

Persisted homes state (localStorage beside the workspace, per profile):

```
{ v: 1,
  order: [elementKey, …],   // sidebar ordering memory (drag to reorder; survives round trips)
  pinned: [sessionId, …],   // sessions whose home is the sidebar
  transientPaneId: string|null }
```

Membership is **derived, not stored** — that is what makes "exactly one home"
un-corruptable:

- **Sidebar handles** = every context WITHOUT a non-transient canvas tile,
  plus every pinned session without a non-transient canvas tile. Ordered by
  `order` (unknown keys append in payload order); dead entries skipped.
- **Canvas-homed** = subject of any non-transient pane.
- **Open (stub) flag** on a handle = its subject is currently the transient
  pane's subject.

Pure operations (pane-layout idiom: identity on any no-op):

- `openTransient(homes, ws, subject)` — subject already in some pane → focus
  it. Else reuse the transient pane (`setPaneScreen`), else reuse an
  `{level:"empty"}` pane (becomes the transient), else `addPane` (< cap),
  else the FOCUSED pane's subject is replaced and that pane becomes
  transient. Returns `{homes, ws, paneId}`.
- `promotePane(homes, ws, paneId)` — clears the transient marker; if the
  subject is a pinned session, unpins it (home is now the canvas).
  Promotion triggers (renderer): typing into the tile's terminal, dragging/
  swapping the tile, or its pin affordance.
- `parkPane(homes, ws, paneId)` — ✕ semantics. Transient pane → just closes
  (home was never the canvas). Non-transient pane → closes AND homes the
  element in the sidebar: session subjects join `pinned`; context membership
  is automatic (no tile ⇒ sidebar). Closing the last pane swaps its subject
  to `{level:"empty"}` instead (never zero panes).
- `moveHomeToCanvas(homes, ws, subject)` — the sidebar→canvas drag. Adds a
  NON-transient pane (cap full → replaces the focused pane, non-transient);
  session subjects leave `pinned`. `order` keeps the key (stable slot if it
  ever comes back).
- `normalizeHomes(homes, contexts, ws)` — prune `order`/`pinned` entries for
  dead entities, clear a dangling `transientPaneId`. Run on every board
  reconcile.
- `serializeHomes`/`restoreHomes` — exact-shape-or-nothing per entry, like
  `restoreCanvas`/`restoreWorkspace`.

## Gestures

| Gesture | Effect |
|---|---|
| Click sidebar handle / mention row / attention fire / deep link | `openTransient` — homes untouched |
| Drag sidebar handle → canvas | `moveHomeToCanvas` (handle leaves the sidebar) |
| Drag canvas tile → sidebar | park: view closes, handle appears/expands |
| ✕ on transient tile | view closes, nothing else changes |
| ✕ on homed tile | element goes home to the sidebar (close = park) |
| Interact with transient tile (type/drag/pin) | promotes to canvas-homed |
| Drag handle within sidebar | reorder `order` |

## Sidebar

- Rows = derived handles. Context handle keeps today's rendering (header +
  chips + session mentions + cause folds); session handle = compact pinned row
  (state glyph + name + narration + context crumb).
- **Stub state** (element open as transient): header/name + state glyph +
  open-dot only; session mentions and narration suppressed. Clicking a stub
  focuses the open tile.
- Mention rows inside a context handle: click = `openTransient` on the
  session. A session that has its own canvas tile shows an ↗ marker on its
  mention.
- Ordering: `homes.order`, drag to reorder. The `readingOrder(canvas)`
  derivation retires with the spatial canvas.
- "N need you" rollup + footer automation strip stay as-is.

## Canvas

- **The canvas IS the pane multiplexer.** `pane-layout.js` unchanged in
  contract: cap 4, `layoutFor(n)` grids, subjects, swap/serialize/restore.
- **`{level:"board"}` retires.** `createWorkspace()` starts with one
  `{level:"empty"}` pane; `sanitizeScreen` maps persisted `{level:"board"}`
  panes to `{level:"empty"}` (compat, same spirit as the island shims).
- **Empty tile** = the composer: New-context CTA + a hint line ("click a
  context in the sidebar to open it here"). It is a valid pane subject, never
  counted as an element, and the preferred slot for `openTransient`.
- **Transient tile chrome**: visually marked (italic title or dashed
  hairline — design QA decides within the token rules) + a pin affordance.
- The spatial layer retires: `.cv-viewport`/`.cv-world` pan/zoom surface,
  `canvas-layout.js` usage, `tend-canvas:<profile>` storage (ignored, not
  migrated), place drag, fit key, board-as-tile (`ensureBoardTile`). Fullscreen
  focus = the existing expand path (`layoutFor(1)`-style), an arrangement
  change, not a mode.
- Deep links: `#context:`/`#session:` = `openTransient` + focus (old links
  keep working); the hash reflects the focused pane's subject; empty subject
  writes no hash.

## Terminals — concurrent attaches (required)

Every session tile is live. The backend already supports concurrent PTYs per
session (`tend_session_terminal_attach` with distinct `role`/`terminalId` — the
agent+shell pair proves it) and the xterm registry is already pane-keyed. The
work is renderer-side: retire the `attachedSessionId`/`activeSession`/
`AGENT_PANE` singletons in favor of per-pane attach state (paneId → sessionId,
terminal, event stream), attach on tile mount, detach on tile close/subject
swap, and route `ensureTerminalEventStream` data by terminal id. Cap 4 bounds
the PTY count. The shell-toggle HUD stays a per-session-tile affordance.

## Case map (what happens to every current behavior)

| Today | Elements model |
|---|---|
| Board screen (spatial place-cards) | Retires; "everything at a glance" = sidebar; empty canvas = composer tile |
| Descend into context | Click (transient) or drag (home) from sidebar |
| Session focus | Isolated session element (transient or homed) |
| Fullscreen session | Expand the tile; Esc restores arrangement |
| Board-as-tile auto-split | Retires |
| `n`/`p` + "N need you" | Fire = `openTransient(session)`; skip rule = "already has a pane" |
| `#context:`/`#session:` | `openTransient` + focus |
| New-session CTA | Inside the context element; empty tile carries New-context |
| Move session between contexts | Unchanged (drop mention on a context element, either surface) |
| Persistence | Workspace (existing) + homes (new); `tend-canvas:*` keys ignored |

## Slices (ticket 025)

1. **Core:** `element-homes.js` (+ mirror + MIRRORS) against the committed
   test contract `src/element-homes.test.mjs`; pane-layout: `{level:"empty"}`
   legal, `createWorkspace` starts empty, board→empty compat in
   `sanitizeScreen`; screen-model: parse/format hash for empty (none), board
   hash parses to empty. Update existing pane-layout/screen-model tests.
2. **Canvas:** board level retires; empty/composer tile; transient chrome +
   promotion; ✕ = park/close per model; spatial surface code removed.
3. **Sidebar:** derived handles + stubs + pinned session rows + reorder;
   `readingOrder` derivation removed.
4. **Drags:** sidebar→canvas (move home), canvas→sidebar (park), reorder.
   Existing nav-drag machinery reused.
5. **Rewires:** attention fires, deep links, boot/restore path (workspace +
   homes + compat), scaffold-ratchet + bootstrap test updates, dead-code
   tombstones (canvas-layout spatial wiring, ensureBoardTile, `tend-canvas:`).
6. **Concurrent attaches:** per-pane terminal state, attach/detach lifecycle,
   event-stream routing; shell toggle per tile.

Gates per slice: `npm test` (node), `bun test agent/extensions/
packages/core/test-bun/`, `cargo test` where Rust is touched, boundary +
design-token + vendor-sync ratchets, QC via `node scripts/qc-server.mjs` +
`/?mock=1` with screenshots (clear `tend-*` localStorage first; hash-only URL
changes need a reload).

## Honest risks

1. **Concurrent PTY memory/lifecycle** — 4 xterms + event streams; detach
   discipline on subject swap is the bug farm. Mitigate: single detach path
   shared by ✕/park/swap/restore.
2. **Transient-slot surprise** — replacing the focused pane at cap 4 may feel
   destructive even though homes make it lossless. Mitigate: the replaced
   subject's handle pulses in the sidebar (it went home, visibly).
3. **Sunk cost** — the ticket-001 spatial layer (canvas-layout.js, 055fd74)
   mostly retires days after landing. Named deliberately: the model was
   wrong, the multiplexer was right.

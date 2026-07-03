# TICKET-024: Agent-manager UI — Cursor-3-style sidebar + tiled canvas

**Status:** implemented on `claude/musing-shtern-f3de79` (2026-07-03), in review —
steps 1–3 complete: reference board (`tmp/024-reference-board/`), approved
proposal (`docs/proposals/agent-manager.md` + prototype), all 7 slices landed
(theme rig, sidebar, canvas tiles + in-tile sessions, drag, persistence,
keybindings + expand, morph retirement). Known follow-ups: concurrent live
terminals per tile (one live terminal today; unfocused session tiles project
the journal), per-row transport badges wait on ticket 023's transport port.
**Label:** P1
**Area:** app
**Depends on:** fractal v4.2 UI on main (2026-07-03); @tend/core decoupling merged (docs/core-package-plan.md) — frontends render, core decides
**Relates to:** 021 (code review view), 022 (surface DSL v2) — shares `app/main.js`/`app/styles.css`; ONE owner at a time for those files
**Created:** 2026-07-03

## Summary

Move Tend's IA from the fractal screen-morph model to a **classic agent-
manager layout**: a persistent sidebar listing sessions grouped by context
(island) on the left, and a **canvas that stays a tiling multiplexer** on
the right. Islands and sessions are draggable from the sidebar onto the
canvas — a session becomes a live pane (terminal/review/surface), an island
becomes its board card / mini-board tile — so the canvas remains free-form
("do whatever you want") rather than a fixed detail view. Aesthetic north
star: **Cursor 3's Agents Window**, across multiple themes.

## Research: Cursor 3 Agents Window (April 2026)

What the sources establish (functional design — see Reference-board step
for the visual layer):

- **Unified sidebar**: every agent in one list — local, cloud, remote SSH,
  and ones started from mobile/Slack/GitHub/Linear. Tend mapping: local +
  remote (SSH profile) sessions in one list, grouped by island; transport
  is a badge on the session row, not a separate screen.
- **Agent cards**: each agent renders as an independent card showing its
  current task, the files it's modifying, and real-time progress. Tend
  mapping: session rows/cards fed by the journal feed (`feed-channel` /
  `board-reduce`) and the attention classifier (`attention-route`,
  `rail-groups`) — status dot, current activity line, files-touched count.
- **Tiled Layout (Cursor 3.1)**: "split your current view into panes to
  run and manage several agents in parallel", **"drag agents into
  tiles"**, "expand panes to focus on a conversation", "keybindings for
  quick navigation and organization", and arrangements **persist across
  sessions**. This is almost exactly Tend's target canvas: keep our
  `pane-layout` multiplexer, add drag-from-sidebar and layout persistence.
- **Design language** (as reported): built from scratch for orchestration,
  not text editing; minimal, purposeful chrome; the Agents Window coexists
  with the classic window rather than replacing it.
- Sources: cursor.com/changelog/3-0 and /3-1, InfoQ "Cursor 3 Introduces
  Agent-First Interface" (2026-04), the-decoder.com Cursor 3 coverage,
  digitalapplied.com Cursor 3 guide, datacamp.com/blog/cursor-3.

Optional comparative benchmarks during design: Claude Code desktop
(FleetView/session list), the Codex app (session-centric review UI —
already the reference for ticket 021), Conductor, Zed's agent panel.

## Step 1 — Reference board (do this FIRST, no code)

Text sources don't capture the pixel-level aesthetic. Using browser tools,
collect 6–10 screenshots of the Cursor 3 Agents Window **across themes**
(Google Images: "Cursor 3 Agents Window", "Cursor 3.1 tiled layout",
cursor.com/blog/cursor-3, YouTube stills; grab light AND dark variants).
Save to `tend/tmp/024-reference-board/` with a notes file distilling:
palette per theme, surface/elevation treatment, border radii, type scale,
row/card density, status-indicator language, tile chrome, drag affordances.
Distill into concrete token proposals for `app/styles.css` `:root` (the
current neutral-Slate token set is the starting point; multiple themes
means tokenized theme switching, not a repaint).

## Step 2 — Proposal doc + inert prototype (STOP for Brian before code)

Follow the repo convention (`docs/proposals/fractal.md` + HTML prototype):
write `docs/proposals/agent-manager.md` + a static
`docs/proposals/agent-manager.html` showing: sidebar (grouped islands,
session rows with status), canvas with 2–3 tiles (terminal pane, board
card, review surface), drag affordance mock, and at least two themes.
Cover explicitly:
- What happens to the fractal screens/morphs: which parts survive (pane
  multiplexer, session view internals, DSL surfaces, attention classifier)
  and which retire (screen-hash navigation? morph transitions between
  board/island/session?). The fractal work is recent and shipped —
  propose reuse, not demolition, and call out anything you'd delete.
- Sidebar spec: grouping (island → sessions), ordering, status dots from
  the classifier, transport badges, counts, collapse behavior, empty
  states, keyboard navigation.
- Canvas spec: tile types (session pane / island mini-board / review doc /
  DSL surface), drag-from-sidebar + drag-between-tiles, expand-to-focus,
  close/park, keybindings, and **layout persistence** (where it lives —
  renderer-local store vs core; note Cursor persists arrangements).
- Theme spec: tokenized themes (at minimum: current neutral-slate dark +
  a light theme + one more from the reference board), switcher location.
Get Brian's approval on the proposal before implementation.

## Step 3 — Implement in slices (each independently shippable)

Suggested slice order: tokens/theming rig → sidebar (read-only, reusing
board-reduce/attention-route) → canvas tiles hosting the existing pane
multiplexer → drag from sidebar → persistence → keybindings → retire dead
fractal chrome. QC each slice via `node scripts/qc-server.mjs` +
`/?mock=1` (mock `__TAURI__` bridge) and screenshots; follow the design-QA
flow used for the fractal work.

## Constraints (non-negotiable, from the decoupling)

- **Frontends render, core decides.** Any new pure logic (sidebar
  grouping, tile layout math, persistence shape) goes in
  `packages/core/src/` with a byte-identical mirror under
  `app/vendor/core/` (add to MIRRORS in
  `packages/core/test/vendor-sync.test.mjs`). The boundary ratchet
  (`scripts/boundary-scan.mjs`, runs in `npm test`) fails on violations —
  never add allowlist entries.
- The webview is **no-build** and can only import inside `app/`
  (frontendDist). No frameworks, no bundler for the renderer.
- Reuse the evacuated core modules: `pane-layout.js` (multiplexer),
  `board-reduce.js` (journal → board state), `attention-route.js` /
  `rail-groups.js` (status), `feed-channel.js`/`feed-source.js` (live
  updates), `screen-model.js` (whatever navigation survives),
  `view-schema.js`/`view-html.js` + `view-markup.js` (DSL surfaces),
  `terminal-bridge.js` (panes).
- Gate: `npm run check` green on every slice (node + bun + cargo + the
  ratchet + vendor-sync). Serve mode (`tend-tauri serve`) renders the same
  `app/`, so the new UI must degrade gracefully there too.

## Acceptance

- Sidebar lists all sessions grouped by island with live status, covering
  local and remote profiles in one list.
- Canvas is a tiling multiplexer: sessions/islands drag in from the
  sidebar, tiles expand to focus, arrangements persist across restarts.
- At least two polished themes, token-driven, switchable.
- Terminal panes, review flow, and DSL surfaces work inside tiles.
- `npm run check` green; boundary ratchet + vendor-sync untouched-or-
  shrinking; proposal doc approved by Brian before implementation began.

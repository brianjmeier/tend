# TICKET-024 Reference board — Cursor 3 Agents Window

Collected 2026-07-03. Sources: cursor.com/changelog/3-0 + /3-1 (Mux video
stills at multiple timestamps), cursor.com/blog/cursor-3, cursor.com/docs/
agent/agents-window, the-decoder.com Cursor 3 coverage, forum.cursor.com
theming threads. All colors below sampled with ImageMagick from the PNGs in
this directory (not eyeballed).

## The board

| File | What it shows |
|---|---|
| `01-agents-window-tiled-full-light.png` | **Hero.** Full Agents Window: sidebar (3 repo groups, 12 agent rows, statuses) + 2×2 tiled canvas (two live chats, one running with progress feed, one New Agent pane with composer). |
| `02-sidebar-closeup-light.png` | Sidebar close-up: `New Agent ⌘N` + `Marketplace` header, repo-path group labels, rows with state glyph + title + cloud badge, `Open Workspace` footer. |
| `03-transport-menu-two-pane-light.png` | Transport picker on the composer: `This Mac / Cloud ✓ / Self-hosted / Worktree`. Two-pane vertical split. |
| `04-tile-chrome-closeup-light.png` | Tile chrome: title + cloud glyph top-left, ⤢ expand + ⋯ menu top-right, `New Agent` pane right. |
| `05-chat-plus-review-panel-light.png` | Three-region: sidebar + chat transcript + diff/review side panel (`Changes PR #89985`, `Mark as Ready`, per-file diff cards with +N −N). |
| `06-agent-tabs-grid-light.png` | Cursor 3.0 agent tabs side-by-side (pre-3.1 tiling): two chats + an editor pane in one window. |
| `07-status-language-walkthrough-light.png` | Status vocabulary: pinned row with age (`10h`), spinner rows, video walkthrough cards in transcript, `Review +54 −5` / `Move to Local` / `Commit & Push` action row. |
| `08-inwindow-file-view-light.png` | Cmd+P file view inside the Agents Window (breadcrumbs, LSP chip) — the window absorbs light editing, editor stays one keystroke away. |
| `09-inwindow-search-light.png` | In-window project search panel (input stack, result rows). |
| `10-editor-dark-chrome-agent-panel.jpg` | Dark counterpart: classic editor in a dark theme, agent panel bottom in dark chrome, `Agents Window ↗` button in titlebar. (Forum: the Agents Window itself ships fixed light chrome; dark is the #1 community ask.) |
| `11-editor-light-command-palette.png` | `View: New Agents Window` command palette; light editor chrome for cross-reference. |
| `12-design-mode-task-list-marketing.png` | Marketing still: kanban-ish `IN PROGRESS 3 / READY FOR REVIEW 3` agent list + browser pane. |
| `13-two-pane-new-agent-composer-light.png` | New Agent pane anatomy: repo picker ▾ + transport glyph ▾ + branch picker ▾ above the composer; `Plan New Idea ⇧Tab` / `Open Editor Window` quick actions. |

## Distilled design language

### Palette — light ("porcelain"), sampled

- Window canvas / pane bg: `#F3F1F1`–`#F0EEEE` (warm off-white, not pure white)
- Pane header strip: `#F0F0F2` (barely distinct from body; separation is by hairline, not fill)
- Sidebar: `#DEDEDE`–`#E0E0E0` **with macOS vibrancy** (wallpaper bleeds through slightly); reads one step darker than the canvas
- Hairline borders: `#DADADA` (sidebar/canvas seam), pane gutters are canvas-colored gaps ~6–8px, not drawn borders
- Chips/code spans: `#F0F0F0` fill, no border, mono text `#5B5B5B`
- Text: primary `#1A1A1A`-ish, secondary `#7A7A7A`, group labels muted and small
- Chroma is *almost absent from chrome*: color only in state glyphs (green spinner, purple PR/branch icon, amber warn triangle, red diff minus), diff +/− (green/red), and the blue link color. No tinted surfaces anywhere.

### Palette — dark (editor chrome counterpart), sampled

- Editor bg `#181818`, panels `#212121`, buttons `#19191B`, borders ~`#2E2E2E`
- Neutral graphite — **no blue tint** (unlike our slate). Titlebar takes the theme tint; content stays neutral.
- Forum threads confirm the Agents Window ships light-only fixed chrome as of 3.1 and dark is the top ask → for Tend, dark stays first-class and light is the port.

### Surfaces & elevation

- One elevation story: flat surfaces separated by hairlines and gaps; shadows only on flying layers (menus, the transport dropdown). No glows, no washes. (Matches our v4.1 rules already.)
- The window is one continuous surface; panes are *cutouts* separated by gutters of the canvas color, each pane clipped with its own radius.

### Radii

- Panes/tiles: ~10px, visibly rounder than our 6px cards
- Prompt/composer fields: ~10–12px (soft, near-pill but not pill)
- Buttons + menu: ~8px; chips ~6px
- Proposal: introduce `--radius-lg: 10px` for tiles/composer, keep 6/4 for cards/chips

### Type scale & density

- UI core 13px; group labels ~11px muted (repo paths, lowercase, no uppercase transform — unlike our micro-labels); tile titles 13px/500; transcript body 14px; mono 12–13px
- Sidebar rows ~30px tall, glyph column + single-line title ellipsized + right-aligned badge; groups separated by whitespace + label only (no boxes, no hairlines inside the sidebar)
- Transcript density is *document-like* (16–20px paragraph spacing, real headings) — closer to a doc than a terminal

### Status-indicator language

- Leading glyph per row = state: animated spinner (working), purple branch/PR glyph (PR open / review), small solid dot (idle/done — dimmed), pin glyph + age (`10h`) for pinned
- Transport is a **trailing badge on the row** (cloud outline glyph; local rows have none) — exactly the ticket's "transport is a badge, not a screen"
- In-pane progress: transient status lines under the prompt (`Setting up environment ▾ → Setting up repository → Loading environment`), then `Worked for 5m 38s` duration line
- Action language: verbs on buttons — `Review +54 −5`, `Move to Local`, `Commit & Push`, `Mark as Ready`, `Run in Cloud`, `Plan New Idea ⇧Tab`
- Diff stats always inline as `+N −N` colored text, never badges

### Tile chrome & drag affordances

- Tile = header (title + transport glyph left; ⤢ expand + ⋯ right) + body + own composer footer (`Send follow-up`)
- Layouts are deterministic splits (2-up vertical, 2×2); drag an agent from the sidebar into a tile to open it there ("drag agents into tiles", 3.1); expand ⤢ = temporary focus mode; arrangements **persist across sessions**
- New Agent is itself a tile type (repo ▾ / transport ▾ / branch ▾ + composer + quick actions)

## Token proposals for `app/styles.css`

Keep the semantic layer names; theme switching = swapping the value set on
`:root[data-theme="…"]`. Three themes:

1. **slate** (current dark, default) — unchanged Radix dark slate mapping.
2. **porcelain** (new light, from the board) — Radix *light* slate scale with
   the sampled warm anchors:
   ```css
   :root[data-theme="porcelain"] {
     color-scheme: light;
     /* Radix slate light, inlined like the dark block */
     --slate-1:#fcfcfd; --slate-2:#f9f9fb; --slate-3:#f0f0f3; --slate-4:#e8e8ec;
     --slate-5:#e0e1e6; --slate-6:#d9d9e0; --slate-7:#cdced6; --slate-8:#b9bbc6;
     --slate-9:#8b8d98; --slate-10:#80838d; --slate-11:#60646c; --slate-12:#1c2024;
     /* semantic overrides where light inverts the book */
     --background:#f3f1f1;         /* sampled canvas, warm */
     --card:#fcfcfc;               /* panes brighter than canvas */
     --muted:var(--slate-3);
     --border:#dadada; --border-strong:var(--slate-7);
     --foreground:var(--slate-12); --muted-foreground:var(--slate-11);
     --faint:var(--slate-10);
     --primary:var(--slate-12); --primary-foreground:#fff; --primary-hover:#000;
     /* state colors: Radix light steps 9/11 for red/amber/green/blue */
   }
   ```
3. **graphite** (new dark, from the board's editor chrome) — neutral, no blue
   cast, one step darker than slate:
   ```css
   :root[data-theme="graphite"] {
     --background:#181818; --card:#1f1f1f; --muted:#262626;
     --border:#2e2e2e; --border-strong:#3a3a3a;
     --foreground:#ededed; --muted-foreground:#b0b0b0; --faint:#8a8a8a;
     /* slate-N aliases remapped onto the neutral ramp so existing var()
        references (scale steps used directly) stay coherent */
   }
   ```
Additions to the shared block (all themes):
- `--radius-lg: 10px` — tiles, composer fields
- `--tile-gap: 8px` — canvas gutters (gap, not border)
- `--sidebar-bg: color-mix(in srgb, var(--background) 92%, var(--card))` or a
  per-theme literal — the sidebar sits one step off the canvas in every theme

Rules that survive from v4.1 unchanged: chroma only where state is; no
glows/washes/pills; hairline+alignment hierarchy; `--accent` interaction-only.
New rule from the board: **gaps, not borders, between tiles** — the canvas
color is the separator.

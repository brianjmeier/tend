# Design polish pass v2 — 2026-07-03 (post-024 redesign)

Mapping of current (2025–26) design guidance onto Tend's redesigned UI (ticket 024:
sidebar + tiled canvas + three-theme rig). From a research sweep (Geist, Radix,
Linear/Raycast breakdowns, Apple HIG, WCAG 2.2, Kowalski motion notes, xterm.js docs)
crossed against a fresh audit of `app/styles.css` / `app/main.js` / `app/theme-boot.js`.

## What the redesign already gets right (validated, no change)

- Three-theme rig: token redefinition per `[data-theme]`, flash-free boot, closed-world
  `var()` usage — no color literals outside theme blocks.
- Radii tokenized (4/6/8/10 as sm/base/md/lg); 4px spacing grid held; motion under
  300ms, one shared ease, transform/opacity only.
- Status encoding is redundant (shape-distinct glyphs ✕◆●◌✓ + labels + chips);
  red reserved for the single "need you" element; one pulse per card.
- Terminal well deliberately stays dark in all themes; xterm chrome re-derived on
  theme switch (⌘T) because xterm snapshots colors at construction.
- Reduced-motion: the global near-zero-duration pattern is kept **as-is** (an audit
  suggestion to slow-instead-of-disable was rejected — end-state preservation with
  no motion is the correct vestibular-safety behavior).

## Improvement map (applied in this pass)

| # | Area | Current | Change | Basis |
|---|------|---------|--------|-------|
| 1 | Focus ring per theme | `--ring` = blue-8 defined once; ~2:1 on porcelain, ~2.5:1 on graphite | per-theme `--ring` override hitting ≥3:1 on each theme's surfaces | WCAG 2.2 focus appearance |
| 2 | Type scale | 14 distinct sizes incl. half-px (9.5/10.5/11.5/12.5/13.5) | snap half-px to whole, tokenize as `--text-*` | dense-dashboard scale discipline |
| 3 | Z-index tokens | 8+ scattered literals | `--z-*` ladder in :root | collision-proofing |
| 4 | Duration tokens | 0.12–0.22s scattered | `--dur-fast/med/base` tokens; pulse loops stay literal | motion consistency |
| 5 | Spacing tokens | on-grid but literal | `--space-1..6`, mechanical replacement of exact matches | 4px-grid tooling |
| 6 | Sidebar keyboard focus | `.sb-row` focus = hover style | explicit `:focus-visible` ring distinct from hover | WCAG 2.2, keyboard parity |
| 7 | Dropdown bg on light theme | `.dropdown-menu` uses `--slate-3` | per-theme elevated-menu bg (porcelain override) | surface layering on light |
| 8 | Radius stragglers | 3px/6px/8px literals (kbd, dropdown-item, diff-file-row) | onto `--radius-sm/md` tokens | 2–4 radii max |
| 9 | Graphite `--faint` | ~4.5:1 (at the floor) | verify visually; bump one step if muddy | WCAG AA margin |
| 10 | Drag affordance | draggable rows/headers give no cue | `cursor: grab/grabbing` on draggable surfaces (no grip icons — keeps the frameless look) | discoverability |
| 11 | Scrollbars | browser default | `scrollbar-width: thin`, transparent track, `scrollbar-gutter: stable` on toggling panes | macOS overlay feel |
| 12 | Island collapse a11y | chevron rotation only | `aria-expanded` wired on `.sb-island-h` | SR announce state |
| 13 | Theme checklist | tribal knowledge | maintenance-checklist comment after theme blocks | future-proofing |

## Rejected / deferred

- Reduced-motion "0.25s linear" rewrite — rejected (see above).
- `scroll-behavior: smooth` — rejected; animates programmatic scrolls, off-idiom for
  dense tools.
- ⠿ grip icons on sidebar rows — rejected; fights the Cursor-sleek frameless
  aesthetic, `cursor: grab` carries the affordance.
- Indicator-dot size unification — deferred; medium churn, low payoff.
- Control heights (26px buttons / 30px rows) — left alone; deliberate 024 density
  choices within guideline tolerance.
- Concurrent live terminals per tile, per-row transport badges — 024's own
  follow-ups, not design polish.

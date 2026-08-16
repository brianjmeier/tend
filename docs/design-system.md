# Tend design system

The stylesheet (`ui/src/styles.css`) is a Tailwind v4 build with three named
layers: **tokens** (`@theme`), **voices** (`@utility type-*`), and
**components** (the semantic classes the markup and the tests speak — unchanged
from before the Tailwind migration; they are the design system's public names).

Preflight is deliberately not imported; the sheet's own base styles are the
reset. Rules consume tokens and voices through `@apply`; selectors, cascade
order, and the narrative comments are the file's structure and do not change
for styling reasons.

## Tokens

All values live on `@theme` tokens; the legacy custom properties in `:root`
(`--paper`, `--muted`, `--hand`, …) are aliases and remain the public surface
for context-authored views (`tokens.*` in `tend-ui.tsx`). Appearance switching
overrides only `--color-*` tokens (and `--region-shadow`) in
`:root[data-appearance="dark"]`.

- **Color** — surfaces (`paper`, `paper-deep`, `surface`, `surface-strong`,
  `region-bg`, `card-bg`, `board-paper`), text (`ink`, `muted`,
  `presentation-text`, the four status tones + `error-text`/`error-bg`),
  lines (`line`, `hairline`, `region-border`, `card-border`), accent family
  (cobalt in light, brass in dark), hand-ink accents (`green`, `brick` —
  agent-authored strokes only, never chrome).
- **Type ramp** (px): `stamp` 10 · `meta` 10 · `fact` 11 · `note` 12 ·
  `card` 13 · `label` 13 · `region` 14 · `compact` 14 · `body` 15 ·
  `hand` 16 · `hand-body` 17 · `window-title` 20 · `headline` 24 ·
  `panel-title` 25 · `wordmark` 27.
- **Radii** — one per role: `region`, `card`, `panel`, `window`, `drawer`,
  `dialog`, `control`, `field`, `bar`. Symmetric; the firm frame never
  wobbles.
- **Elevation** — `shadow-control`, `raise`, `popover`, `menu`, `float`,
  `window`, `dialog`. Exception: the region shadow changes shape per
  appearance (none in light, soft lift in dark) and Tailwind inlines
  `--shadow-*` values at build time, so it stays a plain `:root` variable
  (`--region-shadow`) used as a literal declaration.
- **Spacing** — 4px step, pinned as `--spacing: 4px` (the old `--space-*`
  ramp, mechanized; utilities `p-3`, `gap-2`, … are the ramp).
- **Motion & z** — unchanged legacy vars: `--motion-fast/med`,
  `--fold-duration`, `--ease-out`, `--transition-hover`, `--z-*`.

## Voices (named text styles)

`@utility type-*` carries the full treatment (family, size, weight, tracking,
transform, leading) of each recurring voice; a component `@apply`s a voice
instead of restating it:

- `type-stamp` — living states, rubber-stamped (RUNNING, NEEDS YOU, ERROR).
- `type-eyebrow` — the small uppercase sidebar voice: folder headers, panel
  eyebrows.
- `type-mono-fact` / `type-mono-body` / `type-mono-copy` — machine receipts
  at glance / working / longform size.
- `type-card-title`, `type-label` (the CTA voice), `type-note` (quiet
  secondary print), `type-region-title`.
- `type-hand-note`, `type-wordmark` — the hand, reserved for agent-authored
  text and the wordmark (design-qa.md's two-voices taxonomy).

Add a voice only when a treatment recurs; one-off treatments compose
primitives (`text-note`, `font-mono`, `leading-[1.5]`, …).

## Contexts

Context-authored views may use Tailwind utilities. At view build time, the
daemon compiles one content-fingerprinted, cached sheet per contexts root and
embeds it in the view bundle. The sheet uses the shared design-system tokens,
so color utilities emit `var(--color-*)` references and continue to follow both
appearances.

Named component classes and type voices remain the primary authoring surface;
use raw utilities for layout gaps. Candidate scanning covers the contexts root,
each context's carried `.tend-ui` directory, and the shared `ui/` directory
beside the contexts root.

## Components

The semantic classes are the component names: `session-card`, `tend-chip`,
`action-button`, `quiet-link`, `compact-action`, `icon-action`,
`context-region`, `board-search`, … They keep their names forever:

- Tests assert class names and exact `className` strings; userland views
  copied out of `tend/ui` (rebuild-plan §9) render through these classes.
- Measured geometry is pinned by `styles.test.ts`, which reads the sheet as
  text. The declarations it gates (the chip's 140px clamp, the CTA box's
  `7px 16px` / 34px, the card's click overlay, the fold's 340ms, …) stay
  **literal CSS** inside their rules — everything else in the rule may be
  `@apply`. `appearance.test.ts` likewise pins the theme wiring
  (`background: var(--app-bar-bg)` and siblings) and the WCAG-AA contrast of
  the text tokens; its reader walks the alias chain, so tokens move, not
  values.

When editing a component, keep its selector, keep gated declarations literal,
and express the rest with the tokens and voices above.

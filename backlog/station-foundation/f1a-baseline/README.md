# F1-A baseline audit — today's kit, before the new language

Date: 2026-10-09 · main `98c4070f9` · plan: [F1 and F2](../../../docs/foundation-f1-f2.md)

The "before" every F1 and F2 slice is compared with. No product code changed.
Two commands re-run it:

```sh
bun run audit:tokens
```

```sh
bun run audit:a11y http://localhost:5199 .cache/evidence/f1a
```

The second needs the harness running (`bun run dev --port 5199 --strictPort`)
and fixture views built from the in-repo stations
(`bun tooling/visual/fixture-views.ts examples/stations/brian/stations`).

## What ran

| Check | Scope | Tool |
| --- | --- | --- |
| Colour in its role | 16 token pairs × light and dark, translucent tokens composited over paper | `tooling/visual/token-audit.ts` |
| Semantics | `kit`, `kit-dark`, `shell`, `shell-dark` at 320, 768, 1440 px; WCAG 2.0–2.2 A/AA rules | axe through `@axe-core/playwright` |
| Focus follows the interaction | 80 Tab presses per state at 1440 px; a stop counts as visible when it draws an outline or a ring | `tooling/visual/a11y-audit.mjs` |
| Quiet motion | running animations with and without `prefers-reduced-motion: reduce` | same |
| Real content | horizontal overflow at each width | same |

Not covered yet: the per-family state matrix (it is the F2 inventory),
200% zoom, a screen-reader pass, and dialogs or menus opened during the scan.

## Findings

| # | Finding | Evidence | Severity | Fixed in |
| --- | --- | --- | --- | --- |
| 1 | Input borders are nearly invisible: an empty field's edge measures 1.33:1 in light and 2.36:1 in dark, under the 3:1 a control boundary needs | `line_strong` on `card`, token audit | serious | F1-C `input-line` role (approved `#958aa0` / `#82758c`) |
| 2 | Status text on its own tinted chip fails AA: amber 4.02:1, green 4.28:1 (`rows.tsx:1138-1143`, 10% `color-mix` washes) | axe `color-contrast`, 8 nodes on the kit sheet | serious | F1-C pair matrix adds status-on-wash; F1-D values |
| 3 | Amber text on a light grey surface (`#f6f6f6`) measures 4.22:1 | axe `color-contrast` | serious | F1-D |
| 4 | A row shown at `opacity-60` drops its secondary text to 2.42:1; if the row is settled rather than disabled, it needs a muted colour, not opacity | axe `color-contrast` | serious | F2-2 rows |
| 5 | Interactive controls nested inside interactive rows and tabs (tab with a close button, worker and shell tiles) | axe `nested-interactive`, kit and shell, 4 nodes | serious | F2-2 rows and navigation |
| 6 | Tabs whose close buttons sit inside the `tablist` break its required-children rule | axe `aria-required-children`, 2 nodes | critical | F2-2 |
| 7 | Small targets: tab close 11×11 px, colour swatches 14×14 px, size keys 17×19 px, under 24 px | axe `target-size`, up to 11 nodes | serious | F2-1 controls, F2-7 board chrome |
| 8 | The composer's textarea shows no focus ring; the caret is the only cue (`chat.tsx:479`) | focus pass, both kit states | moderate | F2-5 conversation: decide a ring or a field-level focus state |
| 9 | The kit sheet overflows at 320 and 768 px (920 and 472 px) because it is a fixed-width specimen page | overflow check | not a product defect | F2-9 catalogue renders specimens responsively |

## What passed

- Every text pair in the token audit passes in both themes except the input
  border (finding 1): body, muted, placeholder, accent, status and focus ring.
- The shell has no horizontal overflow at 320, 768 or 1440 px, in light and dark.
- 39 shell and 73 kit focus stops; all but the composer draw a visible ring, and
  none lands off screen.
- Reduced motion is handled as designed: the leaf loader swaps its gust for an
  opacity breathe and the working dot pulses opacity, so nothing moves; both
  keep running under `reduce` on purpose
  (`packages/kit/motion/README.md:34`).
- The shell at 768 px has no axe violations.

[Raw results](a11y-audit-2026-10-09.json) list every rule, node count and the
first five targets per state and width.

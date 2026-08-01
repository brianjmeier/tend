# Landing QC — workflow-led restructure (ticket 05)

Captured 2026-08-01 against `tend/site/index.html` served locally, Chromium at a
1440px-wide viewport, full page, both themes (the toggle stamps `data-theme` on
the root).

| File | What it shows |
| --- | --- |
| `landing-1440-light.png` | Whole page, light: hero → canvas → 01 what it does → 02 how it works → 03 the other half → 04 the board. |
| `landing-1440-dark.png` | The same page, dark. |
| `vignettes-end-1440-light.png` | The vignette strip scrolled to its end, light — the reworked `map the fleet` card with no click-through claim. |
| `vignettes-end-1440-dark.png` | The same strip, dark. |

Checked: section order tells the first proposition before the board; nav links
(`#what`, `#how`, `#agent-board`, `#get`) all resolve; the board's scroll-in
entrance still plays; no overlaps at 1440.

The board demo only paints once it scrolls into view, so these captures scroll
it in first — a naive full-page shot catches an empty board surface.

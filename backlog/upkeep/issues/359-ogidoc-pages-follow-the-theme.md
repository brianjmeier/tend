# UPK-359 — Ogidoc board pages follow the light or dark theme instead of hardcoding light-theme colours

ID: UPK-359
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-487 (report 207). In dark mode, Ogidoc's pages on a Worker's board looked blank: near-black text on the dark board ("I see nothing there"). The `STYLE` every Ogidoc page carries (`examples/stations/brian/stations/workers/ogidoc/pages.ts`) set fixed light-theme colours (`body color:#1f2328`, `.m/.c/.dim #6e7781`, `.prop #8250df`, `.note #9a6700`, `.err #cf222e`, `.th` border `#d0d7de`) over the themed page stylesheet, and `redrawOf` put them back over any hand fix.

## What

- `STYLE` names no fixed colour. `body` keeps its font and margin and inherits the theme's text colour; `.m`, `.c` and `.dim` use `var(--tend-muted)`, `.note` `var(--tend-warning-text)`, `.err` `var(--tend-red)`, `.th`'s border `var(--tend-line)`, and `.prop` stays italic in `var(--tend-accent)` (a token every page receives).
- Ogidoc's own classes stay rather than `tend-meta`: `tend-meta` carries a 24px bottom margin that would change the layout the spec keeps.
- Layout, ids and html structure are unchanged; the next sync redraws open sessions' pages once.
- The ogidoc README says pages use Tend's page theme variables, never fixed colours.

Tests: `ogidoc/pages.test.ts` (turn, plan, box and comments pages name no fixed colour; quiet text is muted, errors red), `ogidoc/ogidoc.test.ts` (a plan page drawn with the old colours is redrawn once after a reload and the next sync draws nothing).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

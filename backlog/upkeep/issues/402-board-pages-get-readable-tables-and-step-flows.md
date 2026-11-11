# UPK-402 — Board pages get readable tables and step flows

ID: UPK-402
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-537 (report 246). The Lead keeps a 1600 px console page of status tables and a list of things the person must act on. `tend-table` used automatic layout (`packages/renderer/src/boards/page-kit.ts`), so one long cell squeezed the other columns and every row wrapped over 3–6 lines; Brian found the console hard to read. The kit had no shape for an ordered path of actions, and the tend-pages skill (`packages/tend/src/agent-guidance.ts`) said only "Tables: `tend-table`", so every Worker wrote its own table and step CSS and pages looked different.

## What

- `tend-table is-fixed`: fixed layout; each cell stays one line and ends in an ellipsis; `data-width="xs|s|m|l"` on a `th` or `col` gives that column 10/15/20/30 % of the table, unsized columns share the rest; a cell's `<div class="tend-clamp">` runs to two lines. A plain `tend-table` is unchanged.
- `tend-flow` holds `tend-lane` lanes (`<ol data-label="Now|Later">`, side by side on a wide page, stacked on a narrow one) of numbered, joined `tend-step` items whose children carry `data-field="action|why|say|unblocks"`; `say` and `unblocks` are labelled by the kit.
- board.patch's description names the variant, widths, clamp and flow fields; the tend-pages skill teaches the markup, at most five columns, one short phrase per cell, detail on a linked page, and no page-local table or step CSS.
- The kit's pseudo-element rules sit outside `:where()` (a pseudo-element inside it is dropped); a test guards it.
- Visual fixture `kit-status` shows a long-cell table and a now/later flow at 1600 px and 420 px.
- The generated Rust wire is regenerated (it also carries the drift #553 left).

## Comments

- Landed in the commit carrying this ticket (trailer `R-537 · UPK-402`).

# UPK-443 — A plain tend-table never squeezes a column below its longest word

ID: UPK-443
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-617 (report 294). On the Lead board, a plain `<table class="tend-table">` on a 900 px page (3–5 columns, long prose in some cells, no colgroup) gave the short-header column almost no width: its header "Goes to" wrapped one letter per line. Agents were hand-writing `table-layout:fixed`, a colgroup with widths and `th{white-space:nowrap}` on every table to avoid it. The cause was `packages/renderer/src/boards/page-kit.ts`: every th and td had `overflow-wrap:anywhere`, which lowers a cell's min-content width to one character, so auto table layout could shrink a short column to a single letter beside a column of prose.

## What

- Cells use `overflow-wrap:break-word`: a column is never narrower than its longest word, and a word longer than the page still breaks. An over-wide table scrolls sideways, as tables already did (`display:block;overflow-x:auto`).
- Headers get `white-space:nowrap` (th only), so a header never splits.
- `tend-table is-fixed` is unchanged.

Tests: `packages/renderer/src/boards/page-kit.test.tsx` (the sheet's cell and header rules; is-fixed rules pinned), and `tooling/verification/page-kit-table.browser.test.ts`, a WebKit proof (`TEND_PAGE_KIT_BROWSER_PROOF=1`) that a 900 px page's 3-column table with long prose draws "Goes to" on one line; before the fix it drew six.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

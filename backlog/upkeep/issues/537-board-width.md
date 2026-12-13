# UPK-537 — Tables and stacked Branches stay readable on note cards

ID: UPK-537
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P2

## Why

A folded table lost columns in a tab and on its own. Vertically stacked Branches collapsed to one character per line.

## How it is proved

Give nested content a usable width. Verify short and long table cells, tabs and two stacked trees at wide and narrow sizes. Keep every column reachable.

## Reports

Devbox, 4 filings. Last revision and report key prefix for each group

- 15 `da6fb3e46849`
- 16 `355c492d5f19`
- 17 `1099b80b3d52`
- 22 `9375791437fe`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Tabs fill their card and wide children stay within the note. Stacked comparisons use two columns when space allows. Chromium checks in both themes at widths 1100, 360 and 390 found all four table columns reachable. The wide comparison used two 517-pixel columns. A canvas can still fit a large note at a small initial zoom. Physical touch was not tested.

Proof in `apps/app/src/descriptions/parts/card/card.test.tsx`, `apps/app/src/descriptions/parts/tabs/tabs.test.tsx`.

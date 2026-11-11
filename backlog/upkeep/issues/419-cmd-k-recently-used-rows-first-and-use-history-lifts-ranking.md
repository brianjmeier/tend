# UPK-419 — Cmd K: recently used rows first, and use history lifts ranking

ID: UPK-419
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-560, item 2 of the "Cmd K: ideas from t3code" page, approved by Brian on 11 Nov. Cmd K kept no record of what was run. With nothing typed it showed Needs you, a block of actions, then sessions in station order, so the sessions Brian opens all day were never at hand. While typing, a row picked every day ranked no higher than one never opened.

## What

- The daemon keeps the ⌘K history in one module, `apps/daemon/src/state/palette-history.ts`. It stores each run as (row id, query, at) in `palette-history.json` next to the page filters, keeps the last 500 runs, and stamps runs with an injected clock. An unreadable file is left as it is, and each read says why.
- Two user-only procedures: `palette.history` answers the newest-first distinct rows with each row's uses, plus the last row picked for each query. `palette.record` takes `{row, query}`. The client exposes them as `paletteHistory.read/record`. The shell reads the history as ⌘K opens and records each run, then reads again.
- With an empty query, a "Recent" section follows Needs you. It shows the last 8 distinct session and authored rows run that still exist, newest first. Actions and rows that no longer exist are skipped. A row shown in Recent or Needs you is not shown again below.
- While typing, rows are ordered by match class, then the query's pick, then score × lift. The lift is 1 + 0.75·recency + 0.25·frequency, each fading with a 14-day half-life, capped at ×2.5. A pick counts when the same query (trimmed, case-folded) chose that row within the last 21 days. Neither the lift nor a pick crosses a match class.
- R-548's exact-name narrowing and R-558's frozen order while open are unchanged. Sections stay a list built from data, so R-565 can add Archived.

Tests: `palette-history.test.ts` (read back, bound, unreadable file), the procedures test (round trip, user-only), and `palette-index.test.ts` (Recent after Needs you skipping dead rows and actions, frequency within a class, a better class still wins, the query pick, fading over 30 days).

## Comments

- Fix: see the commit whose trailer names R-560 · UPK-419.
- The Dioxus app's wire is regenerated for the two procedures. Its palette does not use them yet.

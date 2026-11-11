# UPK-406 — Cmd K: typing a session's exact name lists only that session

ID: UPK-406
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-548 (report 293). Brian pressed Cmd K and typed "silver-mole", a Worker's name, and other Workers were listed too. `packages/renderer/src/shell/search-match.ts` matches a term in the title or in the metadata (subtitle plus keywords), and a Worker's search subtitle is its latest status line, so any Worker whose status line named silver-mole matched. The real one ranked first, but the others still showed.

## What

`paletteSections` (`packages/renderer/src/shell/palette-index.ts`) carries an explicit `identity` on session and authored-search rows: the row's label, plus the represented session's callsign and id. When the trimmed query, normalised as search text (lowercase, diacritics stripped), exactly equals some row's identity, the session and authored sections (and Needs you, which draws from them) keep only those rows. Commands and verbs are unchanged, and a query that is not exactly anyone's name searches as before. `exactIdentity` in `search-match.ts` does the comparison.

Tests (`palette-index.test.ts`, "typing a session's exact name (R-548)"): "silver-mole" and "Silver-Mole" list only silver-mole even though quiet-fox's subtitle is "waiting on silver-mole's PR"; the session id lists only that row; "silver" still lists both; plain session rows narrow the same way.

## Comments

- Landed in the commit carrying `R-548 · UPK-406`.

# UPK-421 — Archive: a better page, and Cmd K finds archived sessions and restores them in place

ID: UPK-421
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-565. Brian: "improve archive's ui in general. CMD+K should also pick up on archived workers when searching and I should be allowed to restore directly from there". Archive rows showed only a title and subtitle: no name, machine, or when or why the session was archived, and no order by recency. Restore and Delete appeared only on hover, a red "Clear all" sat beside the search, restoring left you on the archive page, and Cmd K never listed archived sessions. The daemon did not record when or by whom a session was archived (R-563 showed why that matters).

## What

- Daemon: an archive record keeps `archivedAt` and `archivedBy` (`person`, `itself`, or `station` with its id), written by the archive path from its caller; `sessions.archived` answers them, plus the `machine` it already carried. Older archives have neither, and the renderer drops an `archivedBy` kind it doesn't know.
- Archive page: newest archived first within each station group (while no query is typed); each session row shows its name, its machine when it isn't local, and "archived 3h ago by you / by itself / by <station>"; the list is a listbox navigable with arrows, Enter restores the selected row (also from the search box), ⌘⌫ asks to delete it; the selected row shows its actions without a hover; "Clear all" lives in a quiet "⋯" menu (More archive actions) and keeps its confirm.
- Restore restores, then opens the session in the current pane, through one shared `restoreAndOpen` (`packages/renderer/src/shell/restore-session.ts`) used by the archive page and by Cmd K.
- Cmd K: while a query is typed, a last "Archived" section lists up to 5 matching archived sessions (callsign, id and subtitle as metadata), ranked with `searchScorer`/`compareMatches`, narrowed by `exactIdentity` like live rows. Its sub line reads "Archived · restore and open"; running it restores, then opens. The list loads once when the palette opens and never holds the menu; a failed or unreachable read contributes nothing.

Tests:

- `session-host.test.ts`: archived by the person, a station and the session itself answers `archivedAt` and the matching `archivedBy`.
- `ArchivePage.test.tsx`: newest first; meta line with name, machine, age and archiver; arrows and Enter restore; Enter in the search restores the first match; ⌘⌫ confirms a delete; the selected row shows its actions; Clear all through the menu still confirms.
- `use-archive.test.tsx` and `restore-session.test.ts`: restore, then open; a refused restore opens nothing.
- `palette-index.test.ts`: "tawny" lists archived sessions in a last Archived section; an exact callsign shows only that row; id and subtitle find it; an empty query shows no Archived section; at most five.

## Comments

- Fix: see the commit whose trailer names R-565 · UPK-421.

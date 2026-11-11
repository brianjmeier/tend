# UPK-418 — Archive search finds a session by its name, id and subtitle, ranked as Cmd K ranks

ID: UPK-418
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-564. In the archive (Cmd K → Restore from archive), searching for a session's name (tawny-puma) or its id (sess-aa42b512-ae8b) found nothing, so Brian couldn't find the Worker he wanted to restore. `ArchivePage.tsx` filtered rows with `row.title.toLowerCase().includes(query)`, and the archive's session rows (`use-archive.ts`) did not carry the callsign, although `sessions.archived` answers it.

The same report saw one `sessions.archived` call to the devbox time out after 5 s, and asked that a machine that doesn't answer is named on the page with a retry.

## What

- Archive session rows carry the callsign from `sessions.archived`, and each row shows it quietly beside the title.
- The page filters and ranks with the shared `searchScorer`: a session matches on its title, with its callsign, id and subtitle as metadata; a closed board matches on its title and its owner. Rows sort by `compareMatches`, so groups keep their station grouping, ordered by their best match, with rows by score inside each.
- A query that is exactly a row's title, callsign or id shows only that row, through the shared `exactIdentity` (R-548's narrowing in Cmd K).
- A machine that did not answer is named in a calm status line: "<machine> didn't answer, so its archived sessions are missing." with a Retry press that reads the archive again.
- The timeout path already worked: the daemon channel turns a 5 s deadline into `MachineUnavailable` for that machine, and the archive listing reports it as unreachable instead of failing. A daemon test now pins it.

Tests:

- `ArchivePage.test.tsx`: "tawny-puma" and "sess-aa42b512-ae8b" each show only that row (both failed before); "RBAC" still finds it by title; a subtitle word finds it; a closed board is found by its owner, after a session whose title matches; the callsign shows on the row; an unreachable machine shows the missing notice, Retry reads again, never an alert.
- `use-archive.test.tsx`: the row model carries the callsign.
- `remote-routing.test.ts`: a remote whose `sessions.archived` runs past its deadline is listed as unreachable.

## Comments

- Fix: see the commit whose trailer names R-564 · UPK-418.

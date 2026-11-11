# UPK-425 — A transcript page indexes only the rows appended since the last read, not the whole transcript

ID: UPK-425
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-575. Even after R-550 and R-557, the devbox daemon froze about 20 times an hour for 1.4-6 s, each time while building "a transcript page". Those freezes pushed board changes and other requests past their 5 s deadline. A resting read parses its files again, so every row object is new. To decide whether the timeline still held, the pager's `obtain` (`apps/daemon/src/conversations/conversation-pages.ts`) compared every carried-over row by a JSON-equal walk, `index.items.every(sameRow)`. That walk cost the whole transcript on each page: on the Lead Worker's 64 MB handoff it was the largest part of the page.

## What

- The pager keeps one index per session that only extends. A read with new row objects in the same epoch keeps the timeline when the first row and the last indexed row are unchanged (same cursor and JSON-equal) and no rows went away. It then keys only the appended rows; `rows`, `byKey` and the memory tally grow in place. Anything else (another epoch, fewer rows, a changed edge row) rebuilds the index under a new generation. A rebuild reads only each row's role and cursor, with no parse, hash or JSON compare.
- An entry's `entryId` comes from the row the page ships, so a provisional row that gains a cursor still answers it under its old key.

Measured on copies of the devbox's real transcripts (one 64 MB `tend-handoff.json` from sess-d6f9f3d6-248a and the 32 MB `session.jsonl` of sess-7a674012-15d6). The benchmark used the daemon's own resting read: `readHandoffRows`, `readRestingTail` with the pi transport, `canonicalRows`, `withItems`, then `pager.read`. It served a recent page, an older page, then five rounds of append, re-read, recent page and older page. Numbers are CPU ms; the Mac ran at load 44, so wall time was noise.

| page | before | after |
|---|---|---|
| recent after append, 64 MB handoff + session (10,495 rows) | 96-132 | 0.2-3.4 |
| recent after append, session.jsonl only (4,983 rows) | 48-103 | 8-36 |
| older after append, either | 5-22 | 21-42 |
| first recent page, either | 16-36 | 22-30 |

Profile before the fix (bun --cpu-prof, inclusive time under `read`): `facts`/`canonicalJson` 101 ms, `byteLen`/`JSON.stringify` 92 ms, `obtain` with the `sameJson` walk 80 ms, `previewOf` 70 ms. Of these, only `obtain` grew with the transcript. The rest is bounded by the page's own source (≤ 2.2 MB here). Older pages after an append cost a little more now: the full walk used to copy each row's content version onto its fresh object, so those page rows are hashed again.

Tests:

- `conversation-pages.test.ts`: a generated 64 MB transcript of 9,000 realistic rows is read again as new objects with 3 rows appended. The recent page keeps its timeline and reads only the appended rows, its own rows and the first row; a Proxy over `items` counts the reads. On main the test failed: every row was read.
- The existing `conversation-pages`, `conversation-pages-renderer` and `session-transcript-pages` tests stay green, including rewrites under a new generation, provisional key adoption and provider key reordering.

## Comments

- Fix: see the commit whose trailer names R-575 · UPK-425.
- Not changed here: the resting read itself (handoff parse plus pi transcript decode) took 230-510 ms of CPU per read in the benchmark. "A handoff file parse" already shows separately in the devbox log (longest 1,008 ms at 20:34).

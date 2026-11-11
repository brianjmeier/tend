# UPK-416 — A transcript page costs the page, not the whole transcript

ID: UPK-416
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-557. After R-550 (UPK-408) the devbox daemon still froze 11 times in 50 minutes, for 0.9–3 s each (log 16:47–17:37 UTC, 11 Nov). Ten of the eleven named "a transcript page": 2904, 2368, 2160, 1551, 1701, 1528, 1018, 892 and 383 ms. Each freeze delays everything else on the devbox, board changes included, toward the 5 s deadline.

"A transcript page" is the pager (`conversation-pages.ts`). Whenever a conversation's `items` array was not the one it had indexed, `obtain()` worked out every row's version and size up front: canonical JSON with sorted keys, sha256, then a second stringify for the byte length. It kept those facts per item object, so only rows that kept their identity were spared. Rows lose their identity often:

- A running conversation reconciles after each settle (`conversation-host.ts` `reconcile`). It replaces every item with rows freshly read from the program's file.
- A resting conversation re-read after its stamp changed (R-550's cache) gets fresh rows.
- Any first read of a session builds an index over every row.

On this Mac a 64 MB transcript of 20,000 rows cost 720 ms for a first page and 550 ms for a page after a re-read. Appending rows that kept their identity cost about 40 ms. The devbox at load 4–25 is several times slower.

## What

- The pager works out a row's version and size only when a page ships that row or a content reference names it. A first page or a re-read page now serializes only the rows it ships.
- When the items change, the pager checks that the rows it had indexed are unchanged, so its timeline and keys can carry over. A row passes when it is the same object, or when its cursor matches and its value is JSON-equal: same keys in any order, `undefined` and function values ignored as JSON does. The check walks the values without serializing or hashing them, and a row that passes inherits the facts already worked out for the old one. A changed row still starts a new timeline, as before.
- A row's size is the byte length of its canonical JSON, so working out its facts serializes it once, not twice.
- R-550's resting cache is unchanged. With its kept `items`, a repeat resting page takes the identity path.
- Possible unnamed work, now named: the digest, `JSON.parse` and decode of a carried handoff file (`readHandoffRows`) run under the main-thread watch as "a handoff file parse". R-550 measured about 300 ms for a 64 MB handoff on the devbox. Nothing proves this was the remaining 1,220 ms "no named operation" freeze, but if it was, it now carries a name. The conversation host takes the daemon's main-thread watch for it.
- The Mac's page rate (40–60 a minute) is unchanged.

Tests:

- `conversation-pages.test.ts`: a 4,000-row, 20 MB transcript's first page serializes no more rows than three per row it ships (8,160 serializations before). The same transcript re-read with fresh row objects and three rows more keeps its timeline and serializes only the new page.
- `handoff-file.test.ts`: reading a carried file runs one hold named "a handoff file parse".
- The existing pager, `session-transcript-pages.test.ts` and main-thread watch tests stay green.

After install, the keeper checks the devbox log for an hour: no "a transcript page" freezes over 200 ms. A re-read row is still compared with the row it replaces, but by walking its values instead of serializing and hashing them. If a large conversation still shows a page freeze, the next step is to stop the reconcile from replacing rows it already holds.

## Comments

- Fix: see the commit whose trailer names R-557 · UPK-416.
- Page rate: the Mac's 40–60 page asks a minute need no change for this fix. A repeat ask now costs the page, so the rate matters only if a large conversation still shows page freezes after install.

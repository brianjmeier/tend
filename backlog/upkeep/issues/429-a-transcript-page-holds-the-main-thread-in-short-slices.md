# UPK-429 — A transcript page holds the main thread in short slices and measures each row once

ID: UPK-429
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-601 (report 312). On alpha.243 the devbox froze once in an hour: "the main thread was blocked for 1015 ms while a transcript page (1221 ms) ran". The devbox log shows no single read of a second. Each read held 50–225 ms, and freezes came from several in a row (`a transcript page ×25 (longest 225 ms)` in one minute).

The index was not the cost. A profile of a real 33 MB, 4,983-row pi transcript from the devbox puts a cold index build under 1 ms. The cost was the page's own rows, case (c) in the spec. `read` in `apps/daemon/src/conversations/conversation-pages.ts` hashed every page row (`facts`: canonical JSON and sha256) and, for an oversized row, serialised the whole item again for its preview (`previewOf` → `byteLen(original)`). The page byte budget bounds only the shipped previews, so a page of large tool results measured many megabytes in one synchronous call. A resting session re-read from its file arrives as new, equal objects. That made the `facts` cache, keyed by object, miss on every re-read, so the page rows were measured again each time.

## What

- `read` becomes a sequence of steps: the index first, then the page, one row at a time. `read` and `snapshot` run it whole. The new `readSliced(sessionId, state, query, slicing)` runs it in slices of about 10 ms, each under `slicing.hold`, with `slicing.pause` between slices. The session host's `sessions.transcript` reads through it, and its pause is a clock timer, so the main-thread heartbeat runs between slices. Holds are named "a transcript index" and "a transcript page".
- Each read is pinned to its own row count, so a read paused between slices still answers for the rows it was given while another read extends the index.
- A page row seen before as a different but equal object (same cursor, or the same position, checked with `sameJson`) reuses its measured version and its shaped preview. This holds across an extend and across a restart in the same epoch. A shaped preview is cached per item. Preview shaping reuses the measured byte length instead of serialising the item again.
- The main-thread watch counts what a page did: `transcript index builds`, `transcript index restarts (timeline changed | rows shrank | first row rewritten | last row rewritten)`, `transcript row measures`, `transcript row carries`.

The page's answer is unchanged.

Tests (`conversation-pages.test.ts`): a cold first page of 6,000 rows (over 10 MB in the first hundred rows) answers as the whole read does, in more than one slice, none over 50 ms. A paused read answers for its own rows while another read appends. A re-read with new, equal objects measures no row again. A rewritten last row restarts the index but measures only that row again. `session-transcript-pages.test.ts` now watches `readSliced`.

Before and after on the real devbox transcript, on a Mac: an unsliced cold page took 10 ms, and a synthetic page of 120 KB tool results took 56 ms (devbox CPU is several times slower). Sliced, the longest slice is 10 ms.

Limit: one row whose JSON alone takes more than 50 ms to hash still holds the thread for that one row.

Size: install. After install, count devbox "a transcript page" freezes for an hour: none over 200 ms.

## Comments

- Landed in the commit that adds this ticket.

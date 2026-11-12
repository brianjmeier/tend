# UPK-434 — A handoff file parses in short slices, and a freeze names the memory garbage collection freed

ID: UPK-434
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-603 (report 313). The devbox daemon restarted onto alpha.244 at 23:12:47 UTC. About 10 s after "ready", once the hosting pass ended and clients reconnected, it froze twice: "blocked for 1668 ms while a handoff file parse (1699 ms) … ran", then "blocked for 1422 ms while no named operation ran". In that minute three handoff parses went over budget, the longest 1699 ms.

The devbox's state directory (1,428 conversations) holds 402 `tend-handoff.json` files totalling 9 GB, the largest at the 64 MiB transcript cap (6,236 rows, 89,090 objects, rows up to 3 MB). `readHandoffRows` in `apps/daemon/src/conversations/handoff-file.ts` hashed the whole file, decoded it to one string, ran `JSON.parse` and then decoded every row, all in one synchronous hold. Measured on the devbox against the real file: digest 60 ms, utf8 decode 105 ms, `JSON.parse` 205 ms, about 450 ms in all in a quiet process. Inside the daemon, with its 2 GB heap, that hold became 1.7 s.

The second block had no name because no hold covered it. Steps that run after a parse (`canonicalRows`, `withSaidRows`, `withItems`) take 2–34 ms on the devbox, so they don't account for it. The same unnamed 1–1.5 s blocks also appear in steady state (00:41:21, 1529 ms). The likeliest cause is a collection of the large heap, but the log could not say.

## What

- `MainThreadWatch.sliced(operation, step)` runs a step repeatedly in holds of about 10 ms, all under one name, and yields a turn between holds through the injected `nextTurn`, which the composition root binds to `setImmediate`. `UNWATCHED.sliced` runs the steps without yielding.
- `readHandoffRows` reads through `sliced` as "a handoff file parse". It hashes in 1 MB steps. It then finds row boundaries by scanning the bytes in 64 KB steps; a string in progress is part of the scan state, so a step can stop inside a long string. Finally it parses and decodes one row per step. The refusals are unchanged: missing, link, resized, altered, not JSON, not a list, malformed row, wrong row count.
- The watch takes an injected `heapBytes` (bound to `process.memoryUsage().heapUsed`). A blocked beat during which the heap shrank adds "; garbage collection freed N MB meanwhile". That names the blocks that no hold can.

Tests: `main-thread-watch.test.ts` covers freed memory named on a blocked beat, sliced steps (at most about 10 ms, yielding between holds) and a single slow step tallied over budget. `handoff-file.test.ts` reads a real-size set of two carried files together (6,236 rows each, about 60 MB, unicode and escapes, 1.5 MB rows) under a watch clocked by main-thread CPU time: no hold over 50 ms. Before the fix one hold was 266 ms of CPU, or 1005 ms of wall time on this loaded Mac. An empty carried history reads as no rows.

The devbox's real 64 MB file, read with this code on the devbox: 6,236 rows in 396–478 ms, no hold over 50 ms.

Limit: one row whose JSON alone takes more than 50 ms to parse still holds the thread for that one row (the devbox's largest rows are 3 MB).

Size: install. After install, restart the devbox daemon and read its log for the first minute. Expect no "a handoff file parse" over budget. If a "blocked … no named operation" line remains, it now says whether garbage collection freed memory during it; that decides the follow-up, which is to cut the garbage (rows held per conversation) rather than slice more.

## Comments

- Landed in the commit that adds this ticket.

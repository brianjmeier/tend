# UPK-408 — A resting conversation's transcript is read once, not on every page, and the blocked-thread warning names timers and state writes

ID: UPK-408
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-550 (report 295). Board changes sent to the devbox often failed with "didn't answer board.patch within 5 s". The devbox daemon froze 91 times, for 1.5–2.35 s each, and most warnings said "while no named operation ran".

What the devbox showed (alpha.235, 8 cores, load 6–25). A /proc sampler took the main thread's state, CPU time, GC helper threads and RSS every 50 ms for 34 minutes:

- In the freeze it caught (15:34:47, 1425 ms, unnamed), the main thread was on CPU 98% of the time. It stayed runnable throughout and made no voluntary switches, so no syscall was blocking it. The GC helper threads did nothing, and RSS rose from 1447 to 2134 MB within that 1.4 s. That is synchronous JS building a very large object graph, not GC or IO.
- The devbox holds 301 `tend-handoff.json` files over 1 MB, and many of them are 64 MB (the cap) for conversations handed off repeatedly. `sessions.transcript` of a resting conversation runs `readRestingTranscript` on every call. That reads and checks the whole handoff file: sha256, utf8 decode, `JSON.parse` and per-row decode, about 300 ms and 198 MB of heap for one 64 MB file. The pager then gets a fresh `items` array, misses its index cache, and stringifies, canonicalises and hashes every row again, about 560 ms in one synchronous stretch. Both were measured on the devbox with the daemon's runtime, at load 4. Handed the same `items`, the pager answers in 2–3 ms.
- The Mac reads devbox transcripts 40–60 times a minute. At load 20 or more, one read of a large resting conversation costs 1.5–2.4 s.
- All of that runs after an `await`. The watch timed only an operation's synchronous prefix, so it showed as "no named operation". Timer callbacks and state writes had no name either.

## What

- `session-host.ts` keeps a resting conversation's transcript state for its last 8 sessions. A kept read is valid while the run record, its kept sent turns, the transcript file (inode:size:mtime, through the injected `fileStamp`) and the station titles are unchanged. A repeat read reuses the state, so it is not read again and the pager takes its fast path. A session that goes live drops its kept read. The pager already holds these items for up to 32 sessions, so keeping them adds no new heap.
- `main-thread-watch.ts` adds `holding(name, work)`, a named synchronous hold that `during` now uses, and `timers(owner, timers)`, timers whose callbacks run under the owner's name. The sidecar hands each owner named timers ("the conversations timers", "the hosting timers", …). The state writer names its update ("the state document write"), its encode ("the state document save"; the spine is now encoded before the first await) and its subscriber fan-out ("the state document subscribers"). Session-host names its page build ("a transcript page").
- The 5 s deadline is unchanged.

Tests:
- `main-thread-watch.test.ts`: a timer callback holding 1.2 s is named by its owner, and a synchronous hold is named, returns its value and rethrows.
- `state-writer.test.ts`: an update and a subscriber that each hold past a second are named in the blocked warning.
- `session-transcript-pages.test.ts`: a repeat resting read is neither read again nor re-indexed (one read, same `items` handed to the pager). A change to the run, the sent turns or the transcript file reads it again.
- Two admission tests now expect a queued read to be answered from the history the first reads kept.

After install, the keeper checks that the devbox log shows no unnamed freezes over 1 s for an hour of normal use. If a named one remains, its name says where to look next.

## Comments

- Fix: see the commit whose trailer names R-550 · UPK-408.

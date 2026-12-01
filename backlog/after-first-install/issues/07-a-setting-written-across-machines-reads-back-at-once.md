ID: AFTER-07
Status: done
Type: bug
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [After the first install](../spec.md)

# A setting written to a Home on another machine reads back at once on this one

**Why**: When Home runs on another machine, a setting written from this machine is kept there, and this machine reads Home's settings from the listing the other machine sends. The write answers before that listing arrives, so for a moment this machine still reads the old value. Found on 27 November: the test "with Home on devbox, a Builder starts under it on each machine" failed about one run in four with "No program is chosen for this garden", right after Home's programs had been written. A bisect named `c92d26117b` (a new Home writes its Safety choice when it is started): before it the first listing that held any of Home's values already held the programs; after it a listing with only the Safety choice can arrive first. The gap itself is older than that commit.

**What**: a write that crosses to the machine keeping Home answers only once this machine's listing of that machine has reached the write, so the next read here sees it. The serving side already waits this way for the caller's listing (`farServed` and `caughtUp`); the calling side does not. Until then what a person can notice: a setting changed and used within the same moment on the other machine is read as it was (a Tendy started at once after choosing a program is refused with "No program is chosen"; a Safety choice changed at Home takes a moment to judge calls elsewhere). Trying again works.

**How it is proved**: with the pair's listings held, a setting written to Home from the dialing socket does not answer until they are let go, and a read right after the answer shows the new value. The wait added to `homePlacedOn` in `apps/daemon/src/compose.test.ts` on 27 November is then removed and the two "with Home on devbox" tests still pass twenty runs in a row.

**Ref**: `apps/daemon/src/machines/far.ts` (`farServed`, `unreadWords`), `apps/daemon/src/machines/listings.ts` (`caughtUp`, `settings`), `apps/daemon/src/compose.ts` (`far: (garden) => farListings.settings(garden)`).

## Comments
- 2026-11-28: built on brian/night-settings. A link answer carries the answering machine's listing revision; the router waits on caughtUp after a kept procedure sent away, and ends it with the out-of-reach words when the listing does not arrive. The wait in homePlacedOn is removed; the two "with Home on devbox" tests passed 20 runs in a row.
- 2026-11-28 (review fixes): the link's answer frame is as on main again, so an older and a newer machine still talk. After a kept write answers, the calling side waits for a listing read begun after the answer (`readAfter`, beside `caughtUp` and sharing its wait); if none is kept within the listing wait, the write is answered with its own answer.
- 2026-11-28 (second review fixes): only `settings.write` waits for the far listing; every other kept write answers as on main.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

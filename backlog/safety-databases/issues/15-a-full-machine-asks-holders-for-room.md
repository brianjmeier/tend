ID: SAFE-15
Status: in-review
Type: improvement
Created: 2026-12-07
Project: upkeep
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# A full machine asks the holders for room instead of waiting for the idle stop

**Why**: Once the most databases are running, a Tendy that asks for one waits until a holder sits unused for the idle limit (2 h). A busy holder keeps its database even when it has not touched it in hours. Room opening went to whichever waiter looked first, so a newcomer could beat a Tendy that had waited an hour.

**What**:
- Room goes to the Tendy that has waited longest.
- Once the first in line has waited 10 min, code mails one holder: the one with the longest time without database activity, never a kept one. The letter puts the holder's work first. It answers with `databases.release` or the new `databases.using`.
- A holder that does not answer within 10 min is asked of its Gardener, who answers with `databases.releaseFor` or `databases.using` for it.
- Silence from both keeps the database. Nothing is taken without a yes.
- A holder that keeps its database is not asked again for 30 min, then 1 h, and so on up to the idle limit.
- When no holder can be asked, the waiting Tendy is told to ask the person with `messages.ask`, naming each holder and how long it has gone without database activity.
- The 2 h idle stop stays as it was.

**How it is proved**: `toolkits/databases/index.test.ts`, "making room".

**Ref**: `toolkits/databases/room.ts` (decisions and letters), `toolkits/databases/index.ts` (`askForRoom`, `using`, `claim`), `toolkits/databases/lease.ts` (`hasRoom`, `nextToAsk`).

## Comments
- 2026-12-07: Built from Brian's rulings: always ask the holders; never take without the holder or its Gardener; ask the longest without database activity first; no starving, so aging on both sides.
- 2026-12-07: An isolated review asked for changes, and these are now fixed.
  - A waiter whose build look stops (automations off, an old database that cannot be taken down) holds no place in line after a minute (`LIVE_WAIT_MS`).
  - An ask records the waiter it was for, and lapses when that waiter no longer waits.
  - The decision is made inside the store write.
  - No "ask the person" letter is sent while a holder is still being built.
  - Every role holding the databases tools picks `databases.releaseFor`, so any Gardener can answer.
- Known, accepted:
  - The Gardener role now runs the toolkit's listeners: one more 5 s look per Gardener, which joins the cleanup of leases left behind.
  - A holder that asks again after its worktree changed queues behind older waiters.
  - An older build reading these leases drops them all, as with `kept` before.
  - For auth and full stacks, Supabase's own services may always show connections, so quiet time may rarely count. This predates this change, and the idle stop shares it.
- Open, for Brian: the person is told through the waiting Tendy's agent (a letter telling it to call `messages.ask`), not by an ask raised from code.

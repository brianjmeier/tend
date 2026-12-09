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
- When no holder can be asked, code asks the person in the waiting Tendy's name, one question per holder: Release runs `databases.releaseFor` as the person, Keep runs `databases.using` and spares the holder. The holders are still mailed as their spares run out.
- The 2 h idle stop stays as it was.

**How it is proved**: `toolkits/databases/index.test.ts`, "making room".

**Ref**: `toolkits/databases/room.ts` (decisions, letters and the person's questions), `toolkits/databases/index.ts` (`askForRoom`, `offerRoom`, `using`, `claim`), `toolkits/databases/lease.ts` (`hasRoom`, `nextToAsk`). The seam: `tend.offer` (`packages/tend/src/offer.ts`), held by `apps/daemon/src/proposals/toolkits.ts` as a proposals source.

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
- 2026-12-07: Brian ruled the person is asked from code, through a general seam. A toolkit's own code calls `tend.offer(choices)` as its Tendy. Each choice names one of that toolkit's own tools per option. The daemon shows the choices on that Tendy's proposals card, and the person's pick runs the tool as the person. The fake garden raises one ask per choice. The SDK interface is 20, recording `filledSince`, which the first landing exported without recording.
- 2026-12-07: A second isolated review asked for changes, and these are now fixed.
  - The person is asked only while the waiter is stuck. A waiter that asks again, or whose holder is mailed again, shows no old questions.
  - A pick made from an offer is marked `madeBy: offered`, naming the toolkit and the Tendy. A person-only tool can tell it from the person's own press.
  - A proposal choice says whether the Tendy's agent is told of it (`tells`). Toolkit offers are not told: clearing the card runs Keep, and the agent is not told that nothing was done.
  - A Tendy that ended drops its offers without running anything.
  - `tend.offered()` reads back what is offered, so the listener acts only when the questions change.
  - The questions keep a steady order (by Tendy). An answer that races a re-offer is matched by its content.
- 2026-12-09: Brian ruled the person's questions stay withdrawn while a holder is mailed again, kept databases' included: the holders are asked first.
- Known, accepted:
  - Offers live in the daemon's memory. After a restart the card is shown again within one look (1 min), under a new ask.
  - Answering the card mails the waiting Tendy's agent, as every proposal answer does.
  - The fake garden raises one ask per choice, where the daemon shows one card.

---

2026-12-09, ruled by the person: a holder's parent is asked only when its role holds `databases.releaseFor`. A parent that cannot give the database back (a helper Builder's parent Builder) is skipped, and the holder is spared at its silence as if it had no Gardener.

# UPK-302 — A freed PR lease goes straight to the session waiting on askLease, never to a supervisor that didn't ask, and never back to the session that released it

ID: UPK-302
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-421 (report 169). The supervisor warm-toucan (THE-6166), running Workers on the stacked PRs get-theo-ai/monorepo #4108, #4109 and #4180, saw three things:

- When a Worker came to rest, Pull Requests made the supervisor the lease holder ("hardy-ferret came to rest, so #4180's lease is yours now").
- After the supervisor released #4180, the lease sat with the station while hardy-ferret's askLease stayed pending, until a PRs session granted it by hand.
- On #4109 a Worker was handed back a lease it had released, twice, with the same notice twice.

Causes:

- `lib/pr-leases.ts` `HOLDER_ROWS` sent a dropped lease (archived, stopped, resting out of draft, woken and still resting, returned background Worker) to `supervisor`. R-400 (tend fb241ef) only stopped a parked session counting as stopped. A Worker resting with a PR out of draft still lost its lease to its supervisor.
- `stations/prs/leases.ts` `grantAsked` served pending asks only for a lease with no holder. A lease the station held, which is free, kept its askers waiting.
- `firstAskOf` returned any live asker, including the session leaving the lease. If a session had asked earlier and then took the lease some other way (say, "back in Workers"), its stale ask stayed in the keeper book. A release then granted the lease straight back to it and told it "the lease is yours".

## What

One rule for the next holder whenever a lease leaves its holder (release, hand-off, or a drop for archived, stopped or rest): the oldest live session asking for it. If no one asks, the lease goes free: no one on a draft, the station out of draft. A supervisor holds a lease only by asking, by Brian's reassign, or by the lock keeper's ruling.

- `reconcileLeases` no longer has any supervisor row. When a session is asking and the holder changes, the lease is left free for `grantAsked`. That also applies to the station's "back in Workers" hand-back.
- `grantAsked` grants a station-held lease with no write in flight. It clears the holders' own stale asks, and keys each grant notice by (pr, asker, since).
- `passedOn` (release and hand-off) drops the leaving session's own asks before it picks the asker.
- The grant notice names who let the lease go: "#N's lease is yours now: <previous holder> let it go, as you asked (…)".
- `wakeWords`, `droppedWords` and `stoppedWords` say where the lease goes: the asker, the station, or no one. They never say "your supervisor". The notice ids now include the new holder.
- R-400 is kept: a session resting between turns keeps a draft's lease.

## Comments

- The rest-to-supervisor move was still live after 10:08Z, because R-400 never touched the holder rows. The fix removes it in any case.
- Landed in the commit carrying `Upkeep: R-421 · UPK-302`. Size: reload (station code only).

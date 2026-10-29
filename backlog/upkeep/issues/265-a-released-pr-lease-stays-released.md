# UPK-265 — A released PR lease stays released until its old holder asks or pushes

ID: UPK-265
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-383 (report 158). On dev-brian, bold-deer released #4109's lease three times, and twice it came back to bold-deer with no push or ask. While bold-deer held it, Pull Requests could not record #4109's self-review: marking the draft ready failed with "#4109's lease is with …, so Pull Requests asked it rather than writing", five times from 18:55Z. #4189 looped the same way with sage-bison.

The cause was in `examples/stations/brian/lib/pr-leases.ts`. `release` (in `stations/prs/leases.ts`, reached through `actions.prs.releaseLease` and a finished fixer's hand-back) set the holder to no one, or to the station once out of draft, and recorded nothing else. On the next pass `reconcileLeases` chose a `worker` holder: any live session on the PR's branch that was not in `handed` or `settled`. The releasing session was still on the branch, so reconcile gave the lease straight back to it (the "Worker on its branch" row, or the "back in Workers" row when the station held a draft).

## What

- A lease records who let it go: `released: [{ sessionId, at }]` in the lease book. Books written before this read with none released.
- `holderFor` skips a released session as a `worker` candidate. The mark clears when that session pushes to the branch after it let go, or when the lease is granted to it again (askLease, the lock keeper, or reconcile).
- The release is fed to the lease's history: "released by bold-deer at 20:31".
- With the lease free or with the station, Pull Requests marks the self-reviewed draft ready on its next pass.

Tests: `lib/pr-leases.test.ts` ("a session that let its lease go", and an old lease book decoding) and `stations/prs/leases.test.ts` (a release survives later ticks and is fed, asking gets it back, and the self-review is recorded after the release).

## Comments

Fixed in the commit that adds this ticket (Upkeep: R-383 · UPK-265).

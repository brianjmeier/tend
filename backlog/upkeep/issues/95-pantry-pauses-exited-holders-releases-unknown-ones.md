# UPK-95 — Pantry stops an exited Worker's database after a grace, starts it on revive, and releases leases Workers no longer names

ID: UPK-95
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-156 (report 65). The devbox was at 92% (21 GB free, near Pantry's 15 GB floor). It ran 90 containers; 85 of them belonged to 19 Pantry instances, up from 9 hours to 3 days. `pool.json` held 19 instances and 20 leases, and every lease's holder session had exited, so no instance was free of leases and Pantry never freed any.

Cause: Workers' renew (`stations/workers/database.ts` `tick`) named every non-archived roster entry through `liveHolders`, exited or not. So an exited Worker's lease never aged out, and Pantry's `serveRenew` (`stations/pantry/pool.ts`) only ever renewed. Leases ended only when a Worker called `releaseDatabase`, called `done`, or was archived. `lease-policy.ts` `freeableOf` considers only stopped, unheld shared instances, so a running instance held by an exited Worker was never freeable.

## What

- Workers (`database.ts`): the renew carries `{ holders, paused }`. A holder whose session on Workers' board is exited (terminal gone, or conversation `exited`) for `PAUSE_GRACE_MS` (30 min) is named `paused`. Every other holder, including one Workers cannot see (a PRs lane), is named in `holders`. A renew goes out every 10 minutes as before, and also the moment the split changes, so a revived Worker is named working on the next tick. `isExited` moved to `lib/session-life.ts` and is shared with `finished-pr-archive.ts`.
- Pantry (`pool.ts`): `serveRenew` clears `pausedAt` for leases named working, stamps it for leases named paused, and releases at once any lease named in neither list (granted before the renew was asked, and with no pending ask). A new `matchedToHolders` step stops a ready instance whose leases are all paused, keeping its data, and sets a stopped instance with a working lease back to `starting`. A paused holder that asks again has its lease un-paused, so its database starts before the answer. Shared instances keep running while any holder works. Released isolated instances go through the existing removal; released shared ones become freeable once stopped and unheld.
- Driver (`kinds/supabase.ts`): a drop (`keepData: false`) follows the CLI's `stop --no-backup` by taking down the project's labelled containers, volumes and network, so nothing is left behind.
- Lease gains `pausedAt: string | null` (stored; an older record reads as `null`). `lib/pantry-protocol.ts` reads `paused` and treats a missing one as `[]`.
- Page: each holder row says `paused` when its lease is paused, and each database row shows its disk (`docker system df -v` volume size).
- Docker growth (spec item 4), checked on dev-brian with `du -x`: `/var/lib/docker` holds 11 GB (volumes), `/var/lib/containerd` 4.0 GB (images), and container json logs 171 MB in all. The 31 GB under `/var/lib/docker/rootfs` was the 95 running containers' overlay mounts, counted again through `du` without `-x` (28 KB on disk). Nothing grows beyond images and volumes, so no log cap was added. `docker update` cannot set log options anyway: they are fixed when a container is created, and the Supabase CLI creates them. The disk goes to `/home` (172 GB, the clones, R-155).
- "Drop when done" needed no new path. Archive (Workers' removal hook), `done`, finished-PR archive and R-155's clone freeing (UPK-93, which archives finished builders) all reach Pantry through Workers' existing `release`. A holder that leaves Workers' roster without one is released on the next renew.

Tests: `pantry/pool.test.ts` "holders that exited": an exited holder's isolated database is stopped with its volume kept, stays stopped past a day, and starts on a working renew; a paused holder's re-ask gets the same lease, started; a shared database stops only when every holder is paused or gone; a lease Workers no longer names is released and its isolated database and volume are gone; a lease granted after the renew is kept; a finished Worker's database and volume are dropped; the page shows disk. `workers/database.test.ts` "a holder that exited" covers the grace, an immediate renew on revive, a dead terminal versus an idle prompt, and a PRs holder named working. `workers/pantry-lease.test.ts` runs exit, grace, stop and revive through both stations. `kinds/supabase.test.ts` checks that a drop takes down the labelled leftovers.

## Comments

- Fixed in the commit that adds this ticket (`fix(pantry): stop exited Workers' databases after a grace, start them on revive, release leases Workers no longer names`).

# UPK-379 — Pantry keeps a briefly unnamed holder's lease, and tells a holder whose lease it takes back

ID: UPK-379
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-517 (report 232). On 7 Nov calm-falcon, a live Workers session, held a fresh `full` lease on 55422 (instance 63126fba). It worked at about 19:40 UTC. After the session restarted, 55422 refused connections, and Pantry showed the instance back in the pool as "ready". The lease had been released while its holder was alive, and nothing told the session. THE-6651's proving round lost its database.

Which release path took 63126fba is not recoverable: `pool.json` on dev-brian keeps only its last 20 events (the oldest now 8 Nov 17:08Z), and no request record names 63126fba. The likely path is `serveRenew`'s "Workers no longer names its holder" (`examples/stations/brian/stations/pantry/pool.ts`): it released a lease on the first renew whose `holders` and `paused` both left the holder out, so a session caught between exit and restart, or briefly missing from Workers' list, lost its lease on that pass. Disk pressure was not the path: `freeableOf` skips leased instances. Every release path was silent: `released` only wrote a note.

## What

- A lease carries `missingSince`. A renew that leaves its holder out starts that clock; one that names or pauses the holder clears it. The lease is released as "Workers no longer names its holder" only when the holder has been unnamed for `unnamedGraceMs` (10 minutes). Older `pool.json` leases read with `missingSince: null`.
- Workers already counts a resting or exited holder as working until its pause grace, then paused: never unnamed. That is unchanged.
- Every release whose reason is not its holder's own act ("you released it", "its holder was done with it", "its holder moved to its new database") opens a `database-lost` request (`lost-<lease>`) to Workers with the lease, its port and why. That includes a lease dropped after its holder was paused over a day. Pantry forgets the request once Workers answers it.
- Workers reads `database-lost`. If the holder's session still exists, it mails: "Pantry released your database <lease> on :<port>: <why>. Its data is gone; call actions.workers.database for a new one." It answers `{ told }` either way, so Pantry never addresses sessions.

Tests in `examples/stations/brian/stations/pantry/pool.test.ts`: a holder missing from one renew and named in the next keeps its lease; one missing past the grace is released and told; "nobody renewed it", "its database failed" and "its clone could not be configured" each open one notice naming lease, port and reason; a holder's or the person's release opens none; an answered notice is let go. The older unnamed-holder tests now cross the grace. In `examples/stations/brian/stations/workers/database.test.ts`: the holder is mailed and the notice answered; a gone holder is not mailed and the notice is still answered.

## Comments

- Open risk, not changed: Workers' `sweep` (`stations/workers/database.ts`) releases a clone record's holder that `liveHolders()` no longer lists, through the holder's own release route ("its holder was done with it"), so that path is neither graced nor told. If a later report shows a live holder dropping out of the Workers, PRs or Reviewers rosters, give it the same grace.
- Landed in the commit that adds this ticket.

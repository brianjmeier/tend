# UPK-552 — A held lease whose stack has gone is never read as ready

ID: UPK-552
Status: done
Landed: 3cc27ea5c0
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

On 0.1.79, which carries the UPK-541 to 543 fix (23a615e0bd), a held lease still read as ready after its stack had disappeared. The report also shows the old advertised-port wording that UPK-543 was meant to replace, and the stack being rebuilt again and again. A lease that reads ready with no stack behind it gives its holder an address that leads nowhere.

## How it is proved

To be settled by the Database lane's verification. It starts by checking whether this is a case UPK-543's fix left out, or a new cause. Disposable PostgreSQL only.

## Reports

Devbox, 1 filing. Last revision, report key prefix and build

- 190 `1eb40a7b9527` (0.1.79)

## Comments

14 December 2026. Reserved to Codex's private Database lane. It verifies this after the urgent login fix, UPK-549. Kept apart from UPK-550 and UPK-551.

14 December 2026. Landed in 3cc27ea5c0. The old advertised-port wording is absent from the 0.1.79 source, so revision 190 does not prove another teardown from that build. A separate stale-ready case was real: a published port alone made a held lease read as ready. A ready answer now checks the lease's own login again, within ten seconds, before it gives out the address. A lease with no login must answer its activity check. A port that is listed but whose login cannot be verified is refused with nothing rebuilt, and a healthy lease is kept when the check times out. Verified against a disposable Supabase PostgreSQL 17 server removed between probes, with a stale matching port listing. Proof in `toolkits/databases`: "published ports alone never make an unreachable or replaced PostgreSQL server ready", "a timed-out ready check withholds the address without discarding a healthy lease" and "the same ask again on a ready database checks the ports and login and builds nothing".

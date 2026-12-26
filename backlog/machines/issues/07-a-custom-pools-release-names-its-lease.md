ID: LINK-7
Status: done
Landed:
Type: bug
Created: 2026-12-23
Project: machines

# Release on a custom pool's row names the lease it was drawn for

**Closed without a change**: custom pools are gone since SDK 94, so there is no
such row any more.

**Why**: Release on a browser, database or server row names its lease, so a
newer lease of the same Tendy is left alone. A pool a toolkit makes with
`defineLeasePool` (`packages/tend/src/leases/pool.ts`) names only the Tendy:
its leases have no id. A press on a row drawn before the Tendy gave the lease
back and asked again releases the new one.

**What**: Give each lease of such a pool an id when it is asked for, keep it
with the lease, and have the row's Release carry it, as
`packages/tend/src/leases/hosted.ts` does.

**How to verify**: with a custom pool, draw the row, release and lease again,
then press the old row's Release: it is refused and the new lease stands.

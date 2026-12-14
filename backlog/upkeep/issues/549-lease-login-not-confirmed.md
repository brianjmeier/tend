# UPK-549 — A database lease whose stack is up confirms its own login and becomes ready

ID: UPK-549
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.79, which carries the UPK-541 to 543 fix (23a615e0bd), leases never became ready. The reports say the database did not confirm its lease login, and the lease stayed at building. A Tendy that needs a database cannot work, so every database lease on that build is blocked.

The fix in 23a615e0bd gives each lease its own Postgres login: `admitLease` creates the role and `confirmsLogin` checks it inside the stack, both in `toolkits/databases/supabase.ts`. When the check is unconfirmed, `checkedOut` in `toolkits/databases/index.ts` holds the lease as uncertain and keeps the stack, so it never moves past building.

## How it is proved

A lease on a fresh stack, and on a resumed stack whose volume holds an older lease's role, confirms its login and becomes ready. A login that really fails still names the failure and gives out no connection, and isolation from UPK-541 holds: a stale address is still refused. Regression on disposable PostgreSQL only, keeping existing volumes and credentials.

## Reports

Devbox, 3 filings. Last revision, report key prefix and build for each group

- 185 `3065e506b654` (0.1.79)
- 186 `1d3ff7ba74c3` (0.1.79)
- 191 `d7e75acc68d2` (0.1.79)

## Comments

14 December 2026. Reserved to Codex's private Database lane as P0. It investigates with disposable PostgreSQL only and keeps isolation, existing volumes and credentials. No other lane edits `toolkits/databases` while this is open. No live records, setup, devbox work, install or release.

14 December 2026, later. Revision 191 is the same login failure: the lease stayed at building after earlier advertised-port errors. The Database lane reproduced the role grant failure on an isolated Supabase 17 image, and checked a narrow fix to how the login is first set up, with isolation kept, through Tend's own subprocesses. Its branch is coming.

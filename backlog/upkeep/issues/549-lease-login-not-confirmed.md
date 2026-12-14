# UPK-549 — A database lease whose stack is up confirms its own login and becomes ready

ID: UPK-549
Status: done
Landed: 83ca540e4b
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

Devbox, 6 filings. Last revision, report key prefix and build for each group

- 185 `3065e506b654` (0.1.79)
- 186 `1d3ff7ba74c3` (0.1.79)
- 191 `d7e75acc68d2` (0.1.79)
- 193 `0727b434e411` (0.1.79)
- 194 `aedde2eebec2` (0.1.79)
- 195 `7b9d6392aeca` (0.1.79)

## Comments

14 December 2026. Reserved to Codex's private Database lane as P0. It investigates with disposable PostgreSQL only and keeps isolation, existing volumes and credentials. No other lane edits `toolkits/databases` while this is open. No live records, setup, devbox work, install or release.

14 December 2026, later. Revision 191 is the same login failure: the lease stayed at building after earlier advertised-port errors. The Database lane reproduced the role grant failure on an isolated Supabase 17 image, and checked a narrow fix to how the login is first set up, with isolation kept, through Tend's own subprocesses. Its branch is coming.

14 December 2026. Landed in 83ca540e4b. The lease login is created only by the local Supabase bootstrap role (`supabase_admin`), with its secrets passed over stdin. Its pending login is written down before the grant runs, so a restart or an interrupted grant keeps the same identity, and the next poll checks that login before it creates any role. After three failed polls the lease stops with one actionable failure and keeps its stack and volume, and a re-ask resumes the same volume. Proof in `toolkits/databases`: "only provisioning runs as the local Supabase administrator, and its secrets pass over stdin", "a refused grant on a running auth stack is retried after restart without changing its identity or rebuilding", "an interrupted grant can already have committed, so the next poll checks that login before creating any role" and "a persistent grant/probe failure reaches one actionable failure, and a re-ask resumes the same volume".

14 December 2026. Revisions 193, 194 and 195 are later repeats from the devbox on 0.1.79, which predates this fix. 0.1.80 is the first build that carries it, and repeats from 0.1.80 or later would reopen this ticket.

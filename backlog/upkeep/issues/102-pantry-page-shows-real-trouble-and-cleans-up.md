# UPK-102 — Pantry's page shows only real database trouble, cleans failed databases, ends paused leases, and reads row by row

ID: UPK-102
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-163 (report 69). Brian's devbox Pantry page read as all-broken: nearly every row wore a red "The database said: … postgres@postgres ERROR: …" line, which were Workers' own test queries; 16 databases sat `failed` since 22 Oct holding port blocks and volumes; leases paused 3–4 days held 9.4 GB; rows squeezed status and size to "pau…", showed the full connection URL on some rows, and some holders only as raw session ids.

- `failureOf` (`kinds/supabase.ts`) took any `PANIC|FATAL|ERROR:` log line as the database's own trouble and swapped it in for the CLI's failure text; `instance.error` was then drawn on the row whatever the state.
- `tidied` (`pool.ts`) removed a failed database only through `supabase stop`, and never one a lease still named.
- R-156's pause stopped a paused holder's database but never ended the lease.
- The row put every cell in one shrinking flex line; the holder's name was fixed at ask time.

## What

- **Real trouble only.** One table, `SERVER_TROUBLE` (PANIC, FATAL, ERROR), read only from lines with no client `user@db` before the level. Otherwise the CLI's own words are the failure. The draw carries `error` only while the database is `failed`; reaching ready or stopped clears it as before.
- **Failed databases go.** `failedAt` is recorded on failure. A failed database no lease names is taken down 30 minutes after (`failedTtlMs`): containers, volume and network by its project label (`driver.takeDown`), then its workdir; its block is free, and one event reads "Removed the failed database on :N (failed at HH:MM: <first line>)". One a lease names waits for it.
- **Paused leases end.** A lease paused more than a day (`pausedTtlMs`) and not kept is released and its emptied database dropped with its data, in one event. A new `keepLease` action (the row's Keep press) sets `kept` until the holder is next named working or asks again.
- **Readable rows.** The holder name truncates; status, need, size and address are `shrink-0`. The address is the database's `host:port`. Workers' renew now carries `names` (session id → its board name), and Pantry renames holders from it; a holder known only by its raw id reads "gone · <id>". Station SDK code has no global `sessions.list`, so the name comes from Workers, who sees its holders' sessions.
- **Not done here: the "Symlinks skipped" header chip.** It is the daemon's `carry-skipped` frame (`apps/daemon/src/stations/station-hosting.ts:3424`, word in `packages/protocol/src/wire-vocabulary.ts:140`): Pantry carries `setupRoot` (brian-setup) to dev-brian, and its symlinked Claude Code skills and `CLAUDE.md` are not carried. Rewording or dropping it is daemon/protocol code, an install-size change outside this reload fix.

Tests: `kinds/supabase.test.ts` (client-only errors tell the CLI's words; a server's own ERROR still counts), `pool.test.ts` ("a failed database", "a paused lease", "a row"), `tend.view.test.tsx`, `workers/database.test.ts` (renew names).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

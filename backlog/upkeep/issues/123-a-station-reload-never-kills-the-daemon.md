# UPK-123 — A station reloading under live work never kills the daemon

ID: UPK-123
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-192 (report 90). On 23 Oct the devbox daemon exited with "Fatal unhandled rejection; draining the daemon and exiting 1": Workers' request pass was still listing requests through its handle when Workers reloaded, the handle threw "The station \"workers\" was reloaded; this handle belongs to a retired activation", and nothing caught it. The error appeared 41 times on the devbox and 21 on the Mac through 26 Oct; any reload could take the daemon, and every session on it, down.

The throw comes from daemon code (`sessions/tend-handle.ts`), so hosting's `containFailure` never traced it to a station and the process handler treated it as a daemon defect.

## What

- `retiredActivationError` is now a `RetiredActivationError` carrying its station id. Hosting's `containFailure` absorbs it with one warn line, `[tend] "<station>" work from a retired activation stopped:`, and the daemon keeps running. Every other rejection keeps today's path: a station's own code restarts that station, anything else stays fatal. The retired activation's `ctx.signal` and managed work were already cancelled at retirement.
- Workers' `seedInBackground` (`database.ts`) started the seed-then-settle work before handing it to `tend.manage`, so a manage the retired activation refused left that work running with no listener. The work now starts inside `manage`'s start, so a refused pass starts nothing and the next pass asks again.

Tests: `station-hosting.test.ts` "work a retired activation left running" (a station's unawaited work hits its retired handle after a reload: contained, one log line, no condition; a daemon error no station owns is not contained). `workers/database.test.ts` "a fresh configure seeds only inside the managed work its pass hands Tend…".

## Comments

- Landed in the commit that adds this ticket (`fix(stations): a station reloading under live work never kills the daemon`).

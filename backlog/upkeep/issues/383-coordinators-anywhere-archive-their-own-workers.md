# UPK-383 — A coordinator in any station archives the Workers it started, and only those

ID: UPK-383
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-518 (report 233). Coordinators outside Workers (zesty-eagle and tawny-ibex, Pi-hosted on dev-brian) had no `actions.workers.archive`, so on 7 Nov they mailed the Lead three lists of Workers to archive (THE-7166, THE-7180, #4351). Finished Workers kept their clones and Pantry leases while they waited. The cause is the grant, not Pi: `lib/worker-capabilities.ts` left `archive` out of `PUBLISHED_WORKERS_ACTIONS`. The capability profile and the daemon's capability summary never read the program. Adding the grant alone was unsafe. Workers' archive read its caller through `handOf`, which takes any agent outside Workers for the person, and the supervisor check runs only for session callers. So any outside lane could have archived any Worker.

## What

- `PUBLISHED_WORKERS_ACTIONS` grants `archive`, on the Workers station's own action. `SUB_WORKER_ACTIONS` is unchanged, so no session gains `actions.fixers.archive` or another action its station does not publish.
- Workers' archive takes every agent caller as that session (`callerOf`). Only the person's press, or the Lead's press on Brian's word, reaches any Worker. An agent the person delegated archive to is now held to the Workers it started too (Brian, 8 Nov).
- A refusal names the session that started the Worker, or says that no session did and only the person or the Lead Worker archives it.
- The archive description and the Workers README say coordinators in any station archive their own Workers.

Tests: `lib/worker-capabilities.test.ts` (Fixers, Reviewers, Backlog and Upkeep sessions are granted `actions.workers.archive`; no `.archive` but Workers'), `stations/workers/tend.station.test.ts` (an outside coordinator archives its own Worker; it is refused the Lead's and another coordinator's, with the supervisor named; a delegated agent is held to its own; the person's press archives any).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

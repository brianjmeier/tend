# UPK-234 — A busy daemon names its callers, reads each session's sent turns once, and stops re-walking an unchanged carry

ID: UPK-234
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-335 (report 199). On dev-brian the daemon held a core from boot. It opened every session's `sent-turns` folder about once every 10 s, walked conversation `tend-skills` folders thousands of times, and walked `carried/pantry/setup` and its `.staging`. Calls forwarded from the Mac missed their 5 s bound. A synthetic daemon with 600 resting conversations and no stations or clients made no such reads, so the driver is a caller, and the live box cannot be restarted under a profiler.

## What

- `session-files.ts` reads a session's sent turns from disk once and keeps them until this daemon keeps, takes back or settles a turn for that session. The disk is an injected `SessionDisk`.
- The main-thread watch keeps a tally. For each 60 s window where the process used more than half a core, it logs one line naming the five most called operations (procedures with the calling station, forwarded or not, and station loop passes), with their counts and the sent-turn reads, skill-directory opens and carry walks each caused. Reads outside any call are counted on their own. A quiet window logs nothing.
- `host.activate` of a carry whose digest it applied cleanly less than a minute ago answers with that receipt instead of walking the slot and re-running its steps. A carry with conflicts or a failed step walks again at once. Each walk logs its duration.
- Skill directories are verified only by revive, fork and program switch, which all launch, so their checks stay. The tally counts their opens so the keeper sees which caller launches.
- The devbox's hosting pass does not poll (`daemonHostingPollInterval` is 0 off the Mac), so the discovery workers seen there start from something outside the daemon's timers; the tally names it.

## Comments

- Landed in the commit that carries this ticket. The keeper reads the tally line in the devbox's daemon.log after install and sends the top callers if the load persists.

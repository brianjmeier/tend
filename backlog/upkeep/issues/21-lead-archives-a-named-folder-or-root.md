# UPK-21 — Naming a folder or root Worker lets the Lead archive and file every Worker in it, never reply to them

ID: UPK-21
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

The Lead Worker's archive was refused unless Brian named every Worker in his
messages; naming a folder ("archive The Martinez Case") or a root Worker ("the
outage worker and everything it delegated") covered none of the Workers in it
(R-5, report 2 on dev-brian). The archive press checked each id against
`workerSubject`, whose names are only the Worker's own callsign, ids, tickets
and PR; archive had no `by: "folder"`; a tree archive took running Workers
too; and neither the Safety preamble nor the Lead skill said what a folder or
root covers.

Brian ruled 2026-10-22: naming a folder or root authorizes archive and file
only, running Workers skipped and listed, never replying.

## What

- `archive` takes `{by: "folder", id, reach}`, expanding to every
  non-archived Worker filed in that folder, once, before the name check, so
  the check and the archive see the same Workers; an unknown or empty folder
  is refused.
- The archive press alone names a Worker also by its folder's id and label
  and by every ancestor's callsign, session id, slot and ticket; every other
  press keeps `workerSubject`.
- When the Lead archives a tree or a folder, or a Worker Brian named only
  through its folder or a root above it, running Workers are skipped (and so
  is a resting one with a running Worker below it, which archiving would end) and
  answered as `skipped: [{workerId, reason: "running"}]` beside
  `accepted`/`refused`; a person's own archive is unchanged.
- The Safety reviewer preamble and the Lead skill say: naming a folder or a
  root Worker covers archiving and filing every Worker in it, running ones
  skipped; it never covers replying to or answering them.

## Comments

Fixed by the commit containing this ticket, `fix(workers): a named folder or
root lets the Lead archive the Workers in it` (station code; reload). The
station-level tests live in `stations/workers/tend.station.test.ts`, where the
Workers fixture is.

Left open: filing and renaming folders need no name, so the Lead could file
an unnamed Worker into a folder Brian named and then archive it. Closing that
needs a record of who filed a Worker and when; it is not in this change.

The same push drops the ⌘K titles UPK-18 gave the PRs lead's monitor actions
(`watchPrs`, `wakeAt`, `listMonitors`, `removeMonitor`): only the lead may run
them, so the titles made `ui-actions-agent-callable.test.ts` fail on main.

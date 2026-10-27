# UPK-171 — A Worker whose idle clone was freed is a Worker again when its session works again, grants included

ID: UPK-171
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-258 / R-261 (reports 109 and 110). On dev-brian, PRs fixer tidy-gecko (`sess-4325307d-3199`) was the bound fix session for #4101. After it was moved to Pi, Tend listed only its base tools: no `actions.prs.*`, no `board.*`. The same was true for later briefs on alpha.172. So it could not file `actions.prs.report`.

What the devbox showed:

- The session was alive in `prs`.
- No grant record named it.
- Its PRs roster entry (slot `0bf35fb0…`) read `archived: true`, with `endedAt: 2026-10-26T17:09:13Z` and `cloneRetention.at: 2026-10-27T17:09:26Z`, exactly one `ENDED_GRACE_MS` later.

UPK-98's idle reclaim had run on the resting conversation. Its `settle` (`lib/clone-disposal.ts`) marks the entry archived whether the clone goes or is kept. At 20:05 a new brief revived the session, but `noteEnded` (`lib/worker-lifecycle.ts`) skips archived entries, so the entry stayed archived. `capabilitiesFor` (`lib/worker-delegation.ts`) declares nothing for an archived entry, and the session lost every station grant on whatever program it ran. The switch to Pi only happened to come at the same time. UPK-98 had left this open ("nothing re-provisions it except a restore from the archive").

## What

`noteEnded` now handles an archived entry that carries `endedAt` (the mark the idle reclaim leaves) whose session is back on the board and no longer exited. It treats the session as restored: `markRestored` clears `archived`, `endedAt` and `cloneRetention` at once, so the next declaration grants again, and `provision` prepares the clone again in the background. An archived Worker whose session is gone, or still ended, stays archived. No new daemon call.

Tests (`lib/worker-lifecycle.test.ts`, the first two failing before the fix):

- A session that works again after its clean clone was freed has a live record, and its clone is prepared again.
- A session that works again while its kept clone stayed has a live record, and the kept note is gone.
- An archived Worker whose session is ended or not on the board stays archived.

Related: UPK-170 (daemon) fixed the race where a move or a switch overtook a declaration. That was a second, intermittent way to list only the base set. It was not what kept tidy-gecko without grants.

## Comments

- Landed in the commit that carries this ticket (fix(stations): a Worker whose idle clone was freed is a Worker again when its session works again).
- Size: reload. Brian's live setup gets it through sync-setup.

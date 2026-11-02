# UPK-334 — Archiving says what actually happened, archived Workers aren't shown as open work, and kept clones with unsaved work get one view

ID: UPK-334
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-457 (report 272). On 2 Nov sandy-bear archived 44 Workers three times. Each call answered accepted 44, and all 44 stayed in overview, so it concluded archive was stuck. Nobody was told that 35 of them may hold commits that exist nowhere else.

Reproduced on dev-brian with `sess-58572b92-0c1b`. Its roster entry says `archived: true`, `archivedAt` 2026-11-02T08:03:38Z, `endedAt` 2026-11-01T08:03:35Z, with `cloneRetention` "Local commits or stashes are not covered by the recorded origin refs". The daemon's state document still holds the session on the Workers board (`stations/8/sessions/75`, `alive: false`, not in `archived`).

The cause is not overview reading retention. It is the idle clone sweep:

- `isIdle` in `lib/worker-lifecycle.ts` releases a clone 24 hours after its session exited, and `reclaimOrRetain` settles the entry `archived: true`. It never archives the session, so the session stays on the board. That is why `endedAt` is exactly a day before `archivedAt`.
- A clean clone's session then retires (`hasReclaimedClone`). A retained clone's does not, which is why the listed Workers and the retained clones matched.
- `stateOf` read `archived` only once the session had left the board, so these read `resting` and stayed `grouped`: overview listed them.
- `archiveMany` accepted them for the same reason, then `leave` skipped them because `entry.archived === true`. Accepted 44, nothing done.

## What

- `archiveMany` answers `alreadyArchived: [{slot, sessionId, at, cloneKeptBecause}]`, not `accepted`, for a Worker the roster already holds archived, including one only in the archive file. A call where everything was already archived carries `said` in plain words; any other call has `said: null`. A supervisor outside the Worker's tree is still refused. Reach `tree` under an archived head still takes the Workers below it.
- A Worker archived with a retained clone whose session is dead reads `archived`. It leaves overview and the page, and its session is not drawn loose: `keptClones.sessionsOnBoard` on the draw says why. If its session wakes it is open work again. The clean transition in the archive cascade is unchanged.
- `actions.workers.keptClones` reads each retained clone on request with `lib/kept-clones.ts`, stores nothing, and answers `{clones: [{slot, sessionId, ticket, branch, commitsOnNoRemote, reason}], ignoredOnly}`. Clones kept only for ignored files are a count.
- A folded Kept clones plate at the foot of the Workers page counts from the draw and reads only when opened. Each line has Open (when its session is on the board) and Delete, which asks first and sends `confirmed: true`. Nothing is deleted or moved automatically.

Tests: `lib/worker-delegation.test.ts`, `lib/kept-clones.test.ts`, `stations/workers/archive-subtree.test.ts`, `stations/workers/kept-clones.test.tsx`, `stations/workers/tend.station.test.ts`, `stations/workers/settings.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- The spec asked for the view on the lead's page. A lead board page is HTML that can only link (`packages/boards/src/page-policy.ts`), so it cannot hold a Delete press. The plate stands on the Workers page instead, and the Lead Worker reads the same lines with `keptClones` and deletes with `delete`.
- Lines also cover retention reasons the spec did not name, such as "could not verify": those clones may hold work, so they are not hidden in a count.
- A Worker whose session already left the board has no Open press, because the view has no way to restore it. Restoring from the archive still works.
- These sessions stay on the board, dead, while their clone is kept; `sessions.archive` was never called for them. The session-retirement sweep and its Unsaved work page are unchanged, so a session kept there for three days can also be listed on that page.

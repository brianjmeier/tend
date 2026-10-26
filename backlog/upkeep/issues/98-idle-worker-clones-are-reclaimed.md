# UPK-98 — Clones of finished, ended and unnamed workers are freed: tool output is not the owner's, and a kept clone names the path that kept it

ID: UPK-98
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-158 (report 67). The devbox reached 92% full. 182 archived worker clones stayed on disk as `ignored_local_files`, and most held nothing of the owner's. Clones of sessions that ended without being archived stayed forever: PRs 43, Backlog 9, Workers 11, Retrospective 4. So did 4 clones with no roster entry. Brian archived clones by hand every day.

Causes:
- `REBUILDABLE` in `lib/managed-workspaces.ts` covered build output but not tools' own state (`supabase/.temp`, `supabase/.branches`, `.pi/npm`, `generated`, ignored `bin`). Pantry's `.env` was not covered either. Any of these kept the clone.
- `lib/worker-lifecycle.ts` only disposed clones of archived entries. A session that ended stays on its board as `exited`, so its clone was never assessed.
- No step looked at slot directories that no record names.

## What

- Rebuildable state: the segments `generated` and `bin` count as tool output, as do the segment pairs `supabase/.temp`, `supabase/.branches` and `.pi/npm`.
- `.env`: Pantry's `configureClone` records the file in the slot's `metadata.json` (`written`), but only when Pantry created it (`hadFile` false). Exactly those paths are rebuildable. A hand-placed `.env` still keeps the clone, and so does one Pantry only added lines to.
- A kept clone names its path: the fragment reads `<path> is not tool output`, and the sentence repeats it.
- Ended sessions: the roster records `endedAt` the first time a Worker's session is seen `exited` on the board. It clears it when the session works again. After `ENDED_GRACE_MS` (24h, measured on the injected clock) the clone goes through the archive path: services stop, then the clean/preserved check runs. The session itself is not archived.
- Orphans: each reconcile lists the station's isolated slots. A slot is skipped if any own or peer record names it (slot, inherited clone, or a UUID segment of a cwd), or if it is version-8, i.e. a station's own clone from `deterministicSlot` (the lead and squash clones). A slot seen orphaned on two passes in a row is removed when clean. When it is not, it is kept and listed in `cleanupFailures` as `Clone kept · <fragment>`.
- Applies to PRs, Workers, Backlog and Retrospective (`idleClones: "reclaim"`). Upkeep passes `"leave"`: its builders are R-155's lane.

## Comments

- Tests, each failing before the fix:
  - `lib/managed-workspaces.test.ts`: real temp git clones whose only ignored path is `supabase/.temp/x`, `supabase/.branches/x`, `.pi/npm/x`, `packages/a/generated/x` or `infra/sdk/bin/x` are clean and removed. A `.env` written by Pantry's `configureClone` is removable. A hand-placed `.env` keeps the clone (`.env is not tool output`), and so does one Pantry only added lines to. `notes.local` keeps the clone and is named.
  - `lib/worker-lifecycle.test.ts`: an exited session keeps its clone at 23h and loses it at 25h, and the session is not archived. A clone with local commits is kept with `local commits outside origin`. A session that works again restarts the day. A station on `"leave"` keeps the clone. A clean orphan is removed. A dirty orphan is kept with its reason. A station's lead slot and a peer's inherited slot are never touched.
- Decision: the spec says "exited (departed)". In the code, `departed` means the session left this board, which includes a session that moved to another station and is still working in the clone. So the grace keys on the board's `exited` status, not `departed`.
- Decision: the orphan sweep reads peer rosters strictly. The existing `peerRosters` read turns a failed read into "no peers", and a peer may stand in the clone. So any read failure stops that sweep. Tested.
- Decision: the spec did not mention the PRs and Workers lead/squash clones. They have no roster entry and live in the same root, so the orphan sweep skips version-8 slots, which only `deterministicSlot` makes.
- Open: once a revived session's ended clone has been freed, the session has no checkout. Nothing re-provisions it except a restore from the archive.
- Size: reload.

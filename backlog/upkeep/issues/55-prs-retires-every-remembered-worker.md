# UPK-55 — The PRs station archives every worker a PR remembers when the PR merges or closes, even one it lost track of

ID: UPK-55
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-109 (report 32): about 270 exited PR-worker sessions stayed on the devbox
board, each keeping a full checkout under `prs-workers/workspaces`, and the
disk fell to 13.8 GB free, below Pantry's 15 GB floor. Another 46 roster
entries pointed at sessions the daemon no longer had, so they could not be
archived and their workspaces stayed.

- The cleanup lane skipped every session marked `offBoard`, which is any
  session missing from the live roster (an exited worker included), then
  forgot them, so they were never archived.
- A roster entry whose session the daemon no longer had was marked
  `departed`, never `archived`, so its clone was never reclaimed.

## What

- `stations/prs/lanes.ts`: the cleanup lane archives every session the PR
  remembers, `offBoard` ones included. An answer that the session does not
  exist, or belongs to another station, counts as done.
- `lib/worker-lifecycle.ts`: before disposing, an entry that is `departed`,
  not archived and owns an unretained clone is checked with
  `sessions.await(until: "gone")`. When the daemon has the session nowhere,
  the entry is patched `archived: true`, and the existing stale path reclaims
  the clone, keeping it if it holds local work. A session that moved to
  another station still exists, so its clone is kept.
- Rounds that settle on an open PR keep their session, as before.
- The PRs test fake answers `retire` as the daemon does ("does not exist")
  and can drop a session from the roster while the daemon keeps it.

## Comments

- Landed with the commit "fix(prs): archive every worker a merged or closed
  PR remembers, and reclaim clones whose session is gone" (size: reload).

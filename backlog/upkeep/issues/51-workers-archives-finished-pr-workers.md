# UPK-51 — Workers archives an exited worker once its PR is merged or closed, so its clone is reclaimed

ID: UPK-51
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-110 (report 33): exited Workers-station workers stayed on the board, keeping
their clones, for days after their PR merged (sess-d05c3a51, PR #4058). The
keeper archived 12 by hand during the devbox disk cleanup. Nothing in Workers
looked at a worker's PR after it exited: the station knew the PR only from
`entry.done.pr`, and the reconcile loop ran only `lifecycle.reconcileCleanup`.

## What

- `lib/finished-pr-archive.ts`: a pass over exited, not archived Workers that
  own a clone. The PR is `entry.done.pr`, or else the checkout's current branch.
  A branch that is the repository's default branch, or detached, has no PR and
  is never looked up. The state comes from `pullRequestStateOf` in
  `lib/github.ts` (`gh pr view <ref> --json state`). MERGED or CLOSED archives
  the session; the existing lifecycle then reclaims the clone, or keeps it when
  it holds local work.
- Each Worker is looked up at most once every 10 minutes on the station's
  injected clock. A failed lookup, or a branch with no PR, is "unknown, try
  later" and never archives.
- `createWorkerDelegation` takes a required `runnerFor` (the Workers station's
  GitHub-routed runner) and runs the pass beside each loop reconcile, one at a
  time, so slow GitHub answers never hold up the board.
- Tests: `lib/finished-pr-archive.test.ts` covers merged done PR, closed branch
  PR, open PR, running worker, base branch, branch without a PR, failed lookup,
  the 10-minute window, and skipped entries; `lib/worker-delegation.test.ts`
  shows the loop archiving a merged Worker.
- Not built: archiving workers that sit on the base branch with a clean
  checkout (the report's second ask). The spec keeps them, since they may be
  mid-task and simply exited.

## Comments

- Landed in the commit that adds this ticket (fix(stations): workers archive exited workers whose PR finished).

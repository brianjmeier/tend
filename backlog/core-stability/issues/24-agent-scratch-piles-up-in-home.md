# CS-24 — Agents' scratch files and clones pile up in the devbox home folder

ID: CS-24
Status: needs-triage
Type: bug
Created: 2026-10-28

## Why

On 2026-10-28 the dev-brian home folder held 682 entries, written between August and that day: PR diffs, board and report dumps, security-review goals and logs (`board-1003.json`, `report-867.json`, `pr3709-sec-goal.txt`, `the-5668-unit.log`, …), and 83 folders of working copies (`THE-5934-work` 2.1G, `part2-e2e-work` 1.9G, `sprint-demo-work` 1.8G, `rls-work` 1.5G, `claudecover` 919M, …), more than 10G in total. The daemon's own clean-up (`discardClone`) covers only the clones it made, so nothing ever removed these.

The names are the agents' own: Workers, PR reviews and security passes write files with relative paths while their working directory is `$HOME`, and clone or add worktrees there when they need a second checkout. Likely source: sessions without a workspace (`mode: "conversation"` in `examples/stations/brian/stations/workers/station.ts`) start in home. Several folders held worktrees of Workers' workspace checkouts (`~/.local/state/tend/workers/workspaces/<id>/checkout`), so deleting them leaves stale worktree records in those checkouts. One of them held a commit that was never pushed (`claudecover/wt/3342-final`, `185b55d04`).

## What

- Every session gets a scratch folder of its own (for example `~/.local/state/tend/scratch/<session>`), and it is the session's working directory when the session has no workspace, and its `TMPDIR`.
- The station that owns the session deletes the folder when the session is archived, after checking it has no commits that were never pushed and no changes. If it finds some, the session is held with that reason rather than losing the work.
- A worktree an agent adds from a workspace checkout is listed under that checkout, so removing the workspace prunes it.

Acceptance: a conversation-mode session that writes `foo.json` and clones a repo leaves nothing in `$HOME`. Archiving it removes its scratch folder. A scratch folder holding a commit that was never pushed is kept, and the session says why.

## Comments

- 2026-10-28: the home folder is swept by hand (the 478 entries removed and the saved patch for `185b55d04` in `~/.local/share/home-sweep-20261028/` on dev-brian). The literal `~` folder was a June copy of `.biome-remote` unpacked with an unexpanded path; it was not Tend's.

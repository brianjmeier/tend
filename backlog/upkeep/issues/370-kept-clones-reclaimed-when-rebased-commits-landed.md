# UPK-370 — An archived Worker's clone is reclaimed when its local commits landed on GitHub under rebased shas, and a supervisor can retry a kept clone

ID: UPK-370
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-500 (report 217). Coordinators archived Workers whose commits had all landed on their PR branches after rebases; `git cherry` showed them patch-equivalent. Tend kept every clone (~2.1 GB each, mostly node_modules) as "Local commits or stashes are not covered by the recorded origin refs". The devbox fell to 14 GB free and Pantry, which keeps 15 GB free, refused every lease. Clone retention counted any local commit no origin ref reaches (`managed-workspaces.ts`, `inspectCleanup`), never asking whether its patch was already upstream. A Worker's clone is single-branch, so its PR branch was not even fetched. And once kept, nothing an agent can call re-checked the clone: archive answered `alreadyArchived` and returned.

## What

- Clone retention treats a local commit as covered when an origin ref reaches it, or when `git cherry` against the origin branch of the same name, the clone's branch, or the default branch marks it `-`. It fetches those branches first, since a Worker's clone holds only its own. A stash or any other local ref still keeps the clone.
- A kept clone drops its dependencies and build output (the ignored paths under a rebuildable directory such as node_modules or dist), and `cloneRetention.freedBytes` records the bytes freed. Ignored files such as a local .env stay.
- `workers.archive` on a Worker already archived with a kept clone re-checks it, when the caller is the person or the Worker's supervisor; anyone else is refused as before. `alreadyArchived` answers `cloneReclaimed`, `cloneKeptBecause` and `freedBytes`, and `said` puts it in words.

Tests: `managed-workspaces.test.ts`, with a real repository: commits that landed rebased on the PR branch are covered and the clone is removed; one unlanded patch beside a landed one keeps it; a stash keeps it; a kept clone loses node_modules and dist, keeps its work and .env.local, and reports the bytes. `worker-delegation.test.ts`: a supervisor's re-archive reclaims a now-covered clone; a still-kept one says why and reports bytes freed; a non-supervisor is refused and the clone stays.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

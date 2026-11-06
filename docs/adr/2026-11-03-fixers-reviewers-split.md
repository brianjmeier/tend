# Fixers and Reviewers: one engine, two stations, a seat for each lead, and a gate on first-line pushes

Date: 2026-11-03
Status: accepted. Plan `backlog/pr-stations/plan.md`; Brian's rulings on the
fix flow; build log `backlog/pr-stations/decisions-during-build.md`.

## Context

One Pull Requests station fixed Brian's own PRs and reviewed everyone
else's. The two jobs share a GitHub read, leases and the lane engine, but
not their rails, leads, models or people. Fixes were also pushed by the
fixer itself, so a cheap first-line model could push work no stronger model
had read.

## Decision

- **One engine, two stations.** `lib/pr-station/` holds the engine; each of
  `stations/fixers` and `stations/reviewers` is a thin entry that passes a
  `PrSide` (its lanes, switch, actions and lead). Fixers owns the one GitHub
  read and Reviewers reads what it publishes.
- **A seat for each lead.** A station may declare named seats, each with its
  own fence and ladder (`agents.seats`). Core knows seats, never leads: each
  side spawns its own lead into a `lead` seat on the setup's `leadLadder`.
- **The first line commits; the station pushes.** A new fixer runs on the
  setup's `firstLine` model, wears the `commits-only` ref, commits, and files
  `committed` or `escalate`. One fresh second-pass session in the same clone
  reads that work, takes it over if it is not good, and files `second-pass`.
  There is no back and forth and no round limit. The station pushes exactly
  the filed commit, leased to the head the first line worked on, and posts
  the second pass's thread replies after the push. A hold, and every ADR,
  waits for Brian's Push, which the station carries out.
- **The gate is in code.** Safety refuses every push, readable or not, from a
  session wearing `commits-only` or delegated by one, before leases and
  rules. The fix and second-pass lanes put the ref on; to-workers takes it
  off; an agent cannot change its own refs.
- **Reviews ask a per-PR model seam** (`reviewLaunchOf`), which answers the
  station's ladder for every PR today.
- **Migration from station code.** Each station copies its part of the old
  `prs` state once on first load (a marker; a differing target refuses).
  A retiring `prs` station moves resting sessions to their side and is
  deleted by hand once empty. Sessions archived under `prs` stay in the
  archive under its id; both sides declare `succeeds: ["prs"]`, so either
  may restore one into itself once `prs` is gone.

## Consequences

- A fix lands in two sessions, and every landing comes from the station's
  push. A failed station push leaves the fix held with the reason; nobody
  is told to push.
- `shortcut:` pushes Safety cannot see as pushes (`gh api` ref writes, a
  script that pushes) still go to the rules and the reviewer.
- Ledger records, roster entries and monitors keep their old `prs` station
  name as history.

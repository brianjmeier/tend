# UPK-373 — A lease the lead grants stays with its session, and that session pushes the branch forward itself

ID: UPK-373
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-495 part 2, merged from R-502 and R-503. #4351 was handed to Fixers with to-prs. The Fixers lead granted its lease twice with `releaseLease`, and both times it was back with the fixers station within seconds. On #4352 grand-bison held the lease, but Safety refused its fast-forward push with "The station pushes this after a second pass", because a session the PR was handed to wears commits-only. So a session could hold the lease and still have no way to land its commit.

- `handOffHanded` in `lib/pr-station/store.ts` calls `leases.handOff` for the handed session on every pass, and `handOff` gave the station any lease that session held. The ladder's "handed to PRs" and "its own lane settled" rows did the same, and so did `handBack`. Nothing recorded that the lead had granted it.
- Safety's commits-only refusal came before its lease check, so it refused every push by a commits-only session whoever held the lease.

## What

- The lead's `releaseLease` of a lease held for the station, to an asker, and Brian's `reassignLease` to a session, mark the lease `hold: { by: "lead" | "brian", at }` on that session: a grant (`isGranted` in `lib/pr-leases.ts`).
- Two ladder rows above "handed to PRs": a granted holder that pushed hands the lease back to the station, and a granted holder still standing keeps it, even while it rests. `handOff` and `handBack` leave a granted lease alone. The grant ends when the session lets go, stops, is archived or pushes.
- Safety lets a commits-only session push past its refusal only when every branch it pushes to is granted to it (`isGrantedPush`) and the command is one `git push` alone that only moves branches forward on `origin`: `git` first with no assignment or wrapper before it (`GIT_DIR=`, `env`, `timeout`), no git option before `push` (`-c`, `-C`, ...), the remote named `origin` (no URL or other remote), only allowlisted options (`-u`, `--set-upstream`, `-q`, `-v`, `--no-verify`, `--atomic`), refspecs with a source and no `+` or `:branch` delete, no unreadable word, and no other GitHub write in the command (`isFastForwardPush` in `stations/safety/rules.ts`). A non-holder's push is still refused with words naming the holder and `askLease`.
- `leases` shows a grant as `held: "granted to <holder> by the fixers lead since HH:MM"`. The pr-station README describes grants.

Tests: `lib/pr-station/leases.test.ts` (the lead's grant to the handed session survives passes and rest; its push hands the lease back; a lead releasing a lease the station does not hold grants nothing) and `stations/safety/tend.station.test.ts` (the granted holder's plain push is allowed; force, `+`, a delete, `--tags`, `--prune`, `--mirror`, another remote, a URL, `git -c`/`-C`, a `GIT_*=` assignment or wrapper, a `cd` or `git config` beside it, another branch or a gh write beside it is refused; a non-holder is refused by name; an ungranted commits-only session is still refused).

Known limit: `isGrantedPush` matches the granted lease by branch name, like the lease refusal it sits beside, not by the repository the push reaches; Safety has no cwd-to-project map yet, and it checks the remote is named `origin`, not where `origin` points. The grant goes to the oldest asker, as `releaseLease` always has; letting the lead name the grantee would be a new action input.

Part 1 (UPK-366, 2266d93) is synced to ai-sharing in 026a66484d.

## Comments

- Landed in the commit that carries this ticket (`R-495 · UPK-373`).

# UPK-31 — Safety holds a session's push limit in its own state, and under a limit refuses git forms that push without saying push

ID: UPK-31
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Report R-72. Safety's `pushAllowBranches` gate held only a child that played
along. It read the list from `<cwd>/.pi/permissions.json`, which the child
can rewrite, and it checked only segments containing the word `push`, so
`git send-pack`, `git subtree push` and git aliases pushed anywhere. Brian
ruled that Safety holds the limit in state the child cannot write.

## What

- A push-limit store at `~/.local/state/tend/safety/push-limits.json`, set by
  a `push-limit` request (`{ session, branches }`) and lifted by
  `push-limit-release` (`{ session }`). Only a station may send either; a
  later limit may only narrow; only the station that set a limit releases it.
- The gate intersects the stored limit for `call.sessionId` with the project
  file's list; with no stored limit nothing changes.
- Under a limit, `send-pack`, `subtree push`, `-c alias.*`, git
  subcommands that are not built in, and git started through another command
  (`env git`) are refused as unreadable.
- No station sets a limit yet: which Workers get one waits on Brian (a
  Worker's launch branch is where it starts, not where it pushes).

## Comments

- Landed in the commit that adds this ticket.

# UPK-311 — Safety reads pushes wrapped in timeout or an env prefix, and a refusal quotes the part it couldn't read

ID: UPK-311
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-430 (report 175). Worker 7e46ca42 held #4106's lease and its force-push was refused twice with "Safety cannot read which branch this push goes to"; earlier a Worker's push on #4109 wrapped in `timeout 90` was refused the same way. `gitCallOf` in `examples/stations/brian/stations/safety/rules.ts` only read a segment that started with `git`, so `timeout 90 git push …`, `GIT_SSH_COMMAND=ssh git push …` and `env FOO=1 git push …` were unreadable. Any quote, `$` or backslash anywhere in the segment made it unreadable too, so `git push origin "br"` was refused. The refusal (`unreadablePushRefusal`, `lib/pr-leases.ts`) gave generic advice and never said which part it failed on, and the station log never recorded the command, so the report could not show what was really run.

## What

- `gitCallOf` (shared by `pushTargetsOf` and `destinationsOf`) splits the segment into quote-aware words and skips leading `NAME=value` assignments and the wrappers `timeout [-k N] [-s SIG] <dur>`, `env [-i] [-u NAME] [NAME=val…]`, `nice [-n N]`, `command [-p]`, `nohup`, `time [-p]` and `stdbuf …`. A wrapper option it does not know (`env -S`, `command -v`) is not seen through and stays unreadable.
- The quote/`$`/backslash test applies only to the push's own words: the remote, the refspecs and `--force-with-lease=` values. A word wholly in single or double quotes with no expansion is unquoted; a `$` or backtick stays unreadable.
- `pushTargetsOf` returns `{ token, why }` when it cannot read a push (a variable, an alias, a wrapper, HEAD, no branch named, every branch, not a plain branch name, an option it does not follow). The refusal says "Safety couldn't read `$BRANCH` (a variable) in this push … Write the branch name out: git push [--force-with-lease=<branch>:<sha>] origin <sha-or-branch>:refs/heads/<branch>."
- Every unreadable-push refusal logs the session and the exact command through Safety's new `report` seam (the station log).
- `GIT_ANYWHERE` also sees `git` right after a quote, backtick or `(`, so `sh -c "git push …"` and `$(git push …)` stay unreadable to the lease gate.

## Comments

- Landed in the commit that adds this ticket.

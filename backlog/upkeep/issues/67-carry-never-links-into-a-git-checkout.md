# UPK-67 — The setup carry never writes into a git checkout reached through ~/.pi or ~/.claude

ID: UPK-67
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-125. On the devbox `~/.pi` is a link (from an older bootstrap) to `~/dev/ai-sharing/brian-setup/pi`. `link-carried-setup.sh` linked `$HOME/.pi/agent/<entry>` and `$HOME/.pi/tools`, which resolved inside the ai-sharing checkout: `move_aside` moved the tracked files to `pre-carry` and `ln -sfn` put links in their place. Git saw 482 deletions; a commit there would have wiped the shared setup, and a pull needed a careful restore.

## What

`examples/stations/brian/scripts/link-carried-setup.sh`:

- When `~/.pi` or `~/.claude` is a link whose target is inside a git work tree, the script neither links through it nor replaces it. It warns once ("~/.pi is inside the git checkout …; Tend leaves it alone. Point ~/.pi at a plain folder to use the carried setup."), skips everything under it, and exits nonzero.
- Every other destination: the nearest existing directory holding it is resolved with `pwd -P`; if `git rev-parse --is-inside-work-tree` succeeds there, the entry is skipped with the same line naming the path and checkout, and the step fails. `move_aside` never runs on such a path.
- Repairing the devbox (repointing `~/.pi`, restoring the tracked files) is the keeper's step after this lands.

## Comments

- Tests: `examples/stations/brian/link-carried-setup.test.ts` — linked `~/.pi` into a fresh repo stays clean with a nonzero exit naming the checkout; a plain `~/.pi` that is itself a repo is refused entry by entry; plain folders link as before; a linked `~/.claude` in a repo is left alone while `~/.pi` still links. `carry-declaration.test.ts` unchanged and green.
- Landed in the commit that adds this ticket.

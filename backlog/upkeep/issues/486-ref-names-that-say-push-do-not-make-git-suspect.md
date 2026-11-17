# UPK-486 — A ref name that says "push" no longer makes a read-only git command suspect

ID: UPK-486
Status: done
Type: bug
Created: 2026-11-17
Project: upkeep

## Why

R-703 (report 353). Worker silver-mole fetched a bundle into `refs/heads/the-6423-push`, then ran `log`, `merge-base --is-ancestor` and `rev-list --count`. Safety refused both chains as "a git command that may push", so the squash moved to another checkout and #4106 slipped. `pushTargetsOf` and `destinationsOf` (`examples/stations/brian/stations/safety/rules.ts`) tested `PUSH_WORD` (`\b(?:push|send-pack)\b`) against the whole segment; `\b` treats `-` as a boundary, so `the-6423-push` matched, and `merge-base`/`rev-list` were not in `NEVER_PUSHES`. `destinationsOf` marked such segments unparseable even for `NEVER_PUSHES` subcommands.

## What

- `NEVER_PUSHES` gains the read-only inspection subcommands: merge-base, rev-list, rev-parse, cat-file, for-each-ref, show-ref, ls-files, ls-tree, ls-remote, describe, shortlog, cherry, range-diff, name-rev, count-objects, verify-commit, verify-tag, worktree.
- One `mayPush` decides for both `pushTargetsOf` and `destinationsOf`: a `NEVER_PUSHES` subcommand never may push; any other git subcommand may push when its name or an argument holds `push`/`send-pack` as a command word (after a space, quote, `!`, `(` or shell operator), not inside a ref, path or name like `x-push` or `refs/heads/push`.
- Still refused: `rebase -x/--exec 'git push …'`, `submodule foreach git push`, `bisect run sh -c 'git push'`, `filter-branch` (not a known command), `-c alias.*`, unknown aliases, `send-pack`, and wrappers Safety does not see through. Segments with no git call keep today's rule.

Tests: `rules.test.ts` ("a ref, path or argument that says push"), `tend.station.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

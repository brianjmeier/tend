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
- One `mayPush` decides for both `pushTargetsOf` and `destinationsOf`. `push`/`send-pack` counts only as a word of its own, not inside a ref, path or name (`x-push`, `refs/heads/push`, `HEAD:push`, `main..push`, `push.sh`). For a `NEVER_PUSHES` subcommand only the global options before it (`-c` values) are read, unless it carries an option that runs a command (`--upload-pack`, `--receive-pack`, `--exec`, `--open-files-in-pager` or any abbreviation git accepts, and `-O` or `-u` alone or bundled). Any other git subcommand is read in full.
- Still refused: `-c core.sshCommand/core.pager='…git push…'`, `fetch --upload-pack='…git push…'`, `grep -O'git push …'`, `rebase -x 'git${IFS}push …'`, `rebase -x/--exec 'git push …'`, `submodule foreach git push`, `bisect run sh -c 'git push'`, `filter-branch` (not a known command), `-c alias.*`, unknown aliases, `send-pack`, and wrappers Safety does not see through. Segments with no git call keep today's rule.

Tests: `rules.test.ts` ("a ref, path or argument that says push"), `tend.station.test.ts`.

Size: reload.

## Comments

- Landed in 3b82ed9a; a follow-up commit closes three bypasses the security review found in it (`-c` values, command-running options on NEVER_PUSHES subcommands, `${IFS}` before push).
- A third commit reads abbreviated long options (`--upload-p=`) and bundled short ones (`ls-remote -qu`) as command-running, after a second security review.
- A fourth commit reads those options through shell quoting (`"--upload-pack=…"`, `--'upload-pack'=…`, `\-u`) and reads every argument when one holds a variable, after a third security review.

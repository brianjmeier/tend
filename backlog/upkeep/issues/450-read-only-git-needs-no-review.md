# UPK-450 — Read-only git needs no review, and a check says who started a Worker

ID: UPK-450
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-623 (report 297). gentle-fox, a Worker zesty-eagle started for THE-7547 / PR #4464, was refused `git fetch` and then `git log FETCH_HEAD` on its own docs branch, though Brian's saved decision dec-c6c1bad5 covers "zesty-eagle and the Workers it starts". No fixed rule allowed read-only git (`rules.ts` parsed git only to judge pushes), so every `git log`, `show`, `diff`, `status` and `fetch` went to the AI reviewer. The check prompt named the parent only as "Delegated by: …", so the reviewer read "the Workers it starts" as resting on zesty-eagle's word, and then called a later read-only call a "continuation" of the refused one.

## What

- `rules.ts` `classify`: a git command alone (one segment: no pipe or chain; `git` first, no assignment or wrapper; no global option but `--no-pager`, so no `-c`; no `$`, backtick, substitution or file redirection) whose subcommand only reads is allowed with "Read-only git: no review needed.": log, show, diff, status, rev-parse, ls-files, ls-remote, cat-file, blame, merge-base, describe, shortlog; branch listing only; `tag -l`; `remote` / `remote -v`; `worktree list`; `reflog show`; and `fetch` from a plainly named remote whose refspecs write only under `refs/remotes/` (no `-u`/`--update-head-ok`, `--upload-pack`, `--refmap`, `--prune-tags`). `--output`, `--ext-diff`, `--no-index`, `--contents`, `--upload-pack`, `--exec` and the rest go to review under any abbreviation git accepts (`--upload-p=…`, `--outp=…`); so do the local remote `.`, a diff of exactly two paths, counting every word after `--` (git may read them as plain files, `--no-index`), any word the shell would expand (unquoted `{}`, `*`, `?`, `[]`, a leading `~`) and diff paths outside the tree. Since a repository's own config can make even `git status` run a command (`core.fsmonitor`, `core.pager`, `diff.external`), no pattern vouches for an edit inside a `.git` directory (any case), `~/.gitconfig`, `~/.config/git/config` or `/etc/gitconfig`, or a shell command that names one as the shell reads it (quotes and backslashes undone, a dotfile glob or brace counted as naming it) or runs inside a `.git` directory: those go to review, so a planted config is always seen first. It applies only where no rule matched: a deny or check pattern the person wrote still wins, and pushes keep today's rules.
- `brief.ts`: the check states "This session was started by <callsign> (<id>) through Workers' delegate: Safety's own record, not the agent's word." The preamble adds that a decision naming a session "and the Workers it starts" covers a session the check says it started, and that each check is judged on its own.

## Comments

- Landed in 4da59cf (`R-623 · UPK-450`); a follow-up commit sends shell-expanded words, `--`-separated two-path diffs and pattern-allowed writes to `.git/` to review.

# UPK-452 — Read-only git checks the repo's git config and hooks before skipping review, and a pattern no longer vouches for a shell expansion

ID: UPK-452
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-625 (report 325). Two gaps chained into code no one reviews. (1) An allowed shell command could write git's own files through a variable (`cp x $D/config` with `D=.git`): the git-files guard reads literal text, and `UNSAFE` in `rules.ts` rejected `$(`, backticks and redirections but not a plain `$`. (2) Since R-623, a lone read-only git command (`status`, `log`, `diff`, `show`, `fetch`, `ls-remote`…) skipped review, but git runs programs that its config and hooks name during those commands: `core.fsmonitor`, `core.pager`/`pager.*`, `diff.external`, `diff.*.textconv`/`command`, `filter.*`, `gpg.program` with `log.showSignature`, and hooks such as `post-index-change`. A setting planted through (1) then ran on the next unreviewed `git status`.

## What

- `rules.ts` `segmentVerdict`: an allow verdict for a segment the shell expands becomes a check, "Substitution, expansion or redirection: a pattern cannot vouch for it." This covers `$NAME`, `${…}`, `"$X"`, unquoted `{}`, `*`, `?`, `[]`, and `~user`/`~+`/`~-`. A `$` in single quotes or after a backslash, and a plain `~/`, stay literal. Git's-own-files is checked first, so its reason wins.
- `fetch` and `ls-remote` leave the read-only list and go back to normal review.
- `git-config.ts` (new) `gitRepoRisk`: finds the repo above `call.cwd` the way git does. It uses `.git` as a directory, or follows a `.git` file's `gitdir:` and `commondir`; otherwise a folder holding `HEAD` is a bare repo. It reads the system configs that exist, `~/.config/git/config`, `~/.gitconfig`, the repo's `config` and `config.worktree`, and every `[include]`/`[includeIf]` target, conditions not evaluated. All reads go through Safety's files seam, which gains `list`. Any program key whose exact `key=value` pair is missing from `gitConfigTrusted` in Safety's rules file needs review, with a reason naming the pair and its file. So does a hook in `hooks/` (or `core.hooksPath`) that isn't a `.sample`, a `.gitmodules` file or `modules/` folder, a null cwd, no repo found, or a file that can't be read, parsed or included (missing include, `~user`, cycles). It never fails open. `classify` stays pure: it takes the finding as an input, and the station reads only for a lone read-only git command.
- Brian's rules file gains `gitConfigTrusted` with his `~/.gitconfig` values: `core.pager=delta` and the three `filter.lfs.*` git-lfs commands.

## Comments

- Shortcut: submodule configs are not resolved, so a repo with submodules always gets a review. Upgrade when a repo Brian works in has submodules.
- Landed in the commit with trailer `R-625 · UPK-452`.

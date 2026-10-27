# UPK-169 — A reload landing can't be reported while the setup checkout holds unsynced station or lib files; sync-setup names everything it wrote

ID: UPK-169
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-259. Builders ran sync-setup and committed ai-sharing by hand, and twice in one day the commit took only `brian-setup/tend/contexts/<station>` and left the shared lib behind. After R-243 (48c7fa7), four changed lib files stayed uncommitted, so the devbox ran new PRs code on the old lanes lib. After R-252 (8e724caa), `lib/reviewer-requests.ts` and its test stayed untracked. The devbox runs station code straight from ai-sharing main. sync-setup did no git work, the skill only said "commit and push ai-sharing main", `actions.upkeep.landed` never looked at the setup checkout, and landing.ts's dirty check covered only the station's own folder.

## What

- sync-setup names every path it created, changed or deleted, including the root lib. It ends with the one command that stages exactly those paths: `git -C <tree> add -A -- contexts/<stations…> lib`.
- `actions.upkeep.landed` checks the setup checkout before it records a reload (`setup-check.ts`). It refuses, naming the files, when anything under `brian-setup/tend` is uncommitted or untracked. It refuses as "not pushed" when ai-sharing main is ahead of origin. It also refuses when the landed tend commit's `lib` or touched `stations/<name>` (with each one's `lib` copy) differ byte for byte from the setup tree. Per-station `settings.json`/`example-settings.ts`, `types` and `node_modules` are ignored. Install landings are not checked.
- landing.ts `liveIsMain` refuses over uncommitted changes in the setup's root `lib`, the same way it does for the station's folder.
- The skill and the builder brief say: run sync-setup, stage with the command it prints, commit, push; `landed` checks the rest.

## Comments

- Fixed in the commit that adds this ticket.

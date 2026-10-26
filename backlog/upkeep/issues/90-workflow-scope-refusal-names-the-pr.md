# UPK-90 — Auto-merge refused for missing workflow scope is silent: name the PR and tell Brian once

ID: UPK-90
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-148 (report 83). Between 23:02 and 23:04 UTC on 25 October, three auto-merge presses by the PRs station and herald failed with "refusing to allow an OAuth App to create or update workflow `.github/workflows/ci-flow.yml` without `workflow` scope". The log did not name the PRs, so nobody knew which ones stayed unarmed, and nobody was told.

Two causes:

1. **Brian's credential, not Tend's.** The devbox `gh` login lacks the `workflow` scope. Only Brian can fix it, by running `gh auth refresh -s workflow` on the devbox. Tend does not change credentials.
2. **Tend's part.** `io.ts` ran `gh pr merge --auto` and `gh pr update-branch --rebase` and passed gh's error on unchanged, so it never named the PR. Nothing recognised the scope refusal: the requeue and rebase lanes counted it as an ordinary failure and kept retrying.

## What

- `io.ts`: when GitHub refuses an auto-merge or a rebase, the error reads `auto-merge on owner/repo#N refused: …` (or `rebase on …`).
- `workflow-scope.ts` recognises gh's missing-`workflow`-scope refusal. The store records a block for the PR and the press that met it. The record is saved in `<state>.workflow-scope.json`, so a reload keeps it. The station logs a warning naming the PR.
- The lead gets one mail per day: "#N touches .github/workflows; GitHub needs the workflow scope on the devbox gh login to merge or rebase it: run `gh auth refresh -s workflow` there." The mail lists every PR blocked that day. The day the mail went is saved too, so a second refusal or a reload the same day sends nothing new.
- The requeue and rebase lanes skip a PR blocked today (rule `isNotScopeBlocked`), even at a new head. The next day the station tries once more. A person's Merge or Rebase always tries at once, and when GitHub accepts it, the block is cleared.
- The PR's row shows the block on its land gate (auto-merge) or rebase gate: "blocked · GitHub needs the workflow scope on the devbox gh login: run `gh auth refresh -s workflow` there".

Tests: `workflow-scope.test.ts` (fake gh: one notice naming the PR and the command, and the row shows the block; no new press while blocked, even at a new head; a second refusal the same day sends no new notice; a person's press clears the block; the next day the station tries again; a rebase is blocked on its own gate; other refusals stay ordinary) and `io.test.ts` (other refusals carry the repo and PR number).

## Comments

- Landed in the commit that adds this ticket: `fix(prs): name the PR when GitHub refuses auto-merge or rebase, and tell Brian once a day when the workflow scope is missing`.

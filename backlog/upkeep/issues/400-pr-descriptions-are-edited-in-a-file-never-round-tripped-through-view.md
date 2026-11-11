# UPK-400 — PR descriptions are edited in a file through openBody and saveBody, never round-tripped through view and edit

ID: UPK-400
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-531 (report 240). Workers edited a PR description by reading it with `actions.fixers.view` and writing it back with `actions.fixers.edit`. The agent's program cut view's answer at 8 KB with a "[Showing lines 1-N of M (8.0KB limit)…]" notice, and `edit` (`lib/pr-station/writes.ts`) PATCHed that cut text without comparing it to the description it replaced: Theo #4385 lost its Decisions and How tested sections, and #4357 lost everything after line 37.

## What

- `actions.fixers.openBody({ pr, repo? })` writes the PR's whole current description to `<checkout>/.git/tend/pr-bodies/<owner>-<name>-<pr>.md` in the caller's checkout (inside `.git`, so it is never committed) and keeps a record of what it wrote (its sha256 and text). It answers the path and size, never the text. The checkout is the caller's `cwd` on the Workers, Fixers or Reviewers roster, as Workers finds a database holder's; a caller in no checkout is refused plainly.
- `actions.fixers.saveBody({ pr, repo? })` reads that file and checks GitHub's description is still the one openBody wrote. If it changed, it refuses with nothing written, keeping the edit in `….mine.md` and GitHub's description in `….github.md`, and says to openBody again and carry the changes over. Otherwise it PATCHes the file's text whole and deletes the file and the record. It refuses an empty file or one holding the `[Showing lines` notice. Own-PR-only like `edit`.
- `edit` keeps title, base and draft, and refuses a body holding the notice, pointing at openBody/saveBody.
- Both are granted wherever `edit` is (`WRITE_ACTIONS`, `PR_SESSION_ACTIONS`). The `edit`, `view` and `attach` guidance, the hand-back "set the PR description" words, and the PR station README name openBody/saveBody; the `tend-prs` skill in ai-sharing says the same.

Tests: `lib/pr-station/writes.test.ts` with a fake GitHub and a temporary checkout: a 20 KB description opens whole with no body text in the answer; an edited file saves in one PATCH and the file is gone; a description changed on GitHub refuses with no PATCH and names both versions; a notice or empty file refuses with no PATCH; edit with the notice refuses with no PATCH; no checkout refuses plainly; the PR-body instructions name openBody/saveBody, not view and edit.

## Comments

- Landed in the commit that carries this ticket (trailer `R-531 · UPK-400`).

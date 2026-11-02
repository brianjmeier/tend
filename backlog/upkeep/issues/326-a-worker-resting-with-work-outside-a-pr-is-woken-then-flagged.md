# UPK-326 — A Worker resting with work outside a PR is woken once to finish it, then flagged to its supervisor and lead

ID: UPK-326
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-450 (report 182). On 2 Nov the Workers lead audited Brian's 47 In Progress tickets: 5 had a pushed branch with commits and no PR (THE-6685 with 5 commits, THE-6682, THE-6662, THE-6659, THE-6629), and 4 had resting Workers with uncommitted files. Their Workers had rested since 30 Oct and nobody was told. The supervisor's rest mail (`lib/supervisor-mail.ts`) said how the Worker stopped and its last words, but never looked at its checkout; `lib/unsaved-work.ts` was read only to refuse archiving.

## What

- `lib/rested-work.ts`: when a Workers Worker with a clone rests, its checkout is read once per rest revision through the injected command runner: uncommitted or untracked files and commits on no remote (through `unsavedWorkIn`), or its branch pushed ahead of its base with no open PR (`gh pr list --head`). A Worker whose goal starts with research or review, or that wears a PR ref, is exempt from the last check.
- The first rest with such work wakes the Worker once, steering: "You rested with <what>. Open the PR (or commit and push first), or reply with why this work should not become a PR." Its supervisor is not mailed for that rest.
- Resting again with it flags it: the supervisor's rest mail leads with "rested with <what>", and the lead's board "Rested with work outside a PR" gets one line per Worker with an Open press. A flagged checkout is read again every 10 minutes; a clean read clears the line. `actions.workers.dismissRestedWork` takes a line off, once Brian says so, until what it rested with changes.
- The first pass after a reload flags Workers already resting without waking them.
- Only Workers checks (`checksRestedWork: true`); PRs, Backlog, Upkeep and Retrospective do not.
- The lead-board page drawer moved out of `lib/session-retirement.ts` into `lib/lead-page.ts`, shared by both pages.

## Comments

- Fixed in the commit that carries this ticket (trailer `R-450 · UPK-326`). Size: reload.

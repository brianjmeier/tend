# UPK-252 — PRs: a watch can fire on a new push, so "on every push, comment X" runs without a session

ID: UPK-252
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-361 (report 144). Brian asked the PRs lead to post "@coderabbitai resolve" on every push to #3580 and #3997. `watchPrs` could require only `ci-green-at-head` or `bot-approved-at-head` (`lib/worker-monitors.ts` `PR_REQUIREMENTS`), so the earliest a watch fired was after CI went green on the new head, and never if CI failed. The lead's guidance (`stations/prs/lead.ts`) named no action a watch can run, so it missed `actions.prs.comment` and fell back to a mail monitor that wakes it to comment by hand.

## What

- `new-head` joins `PR_REQUIREMENTS`. It holds for every head the watch has not fired for, including the one it first sees, so a watch fires soon after arming and again on each push. It reuses `firedHeads`; listed with other requirements, all must hold, so `new-head` with `ci-green-at-head` is today's `ci-green-at-head`.
- `watchPrs`' input and the lead's guidance describe `new-head`, give the comment example (`require: ["new-head"], then: {kind: "act", action: "actions.prs.comment", input: {body: "@coderabbitai resolve"}}`), say `requestReview` is a watch's act only when Brian chose the reviewers, and say one action per watch: a second action needs a second watch.

Tests:

- `lib/session-monitors.test.ts`: a new-head watch that comments runs `actions.prs.comment` once per head, before CI is green; a new-head watch with ci-green-at-head fires only once CI is green there.
- `stations/prs/lead.test.ts`: the lead's skill shows the comment watch, the requestReview rule and one action per watch.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

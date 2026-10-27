# UPK-147 — PRs page names who holds a PR's lease, what for and since when

ID: UPK-147
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-233 (report 127). #3995 said "Queued: its lease is with another. The fixer starts once that clears; Stop lets the press go." Brian could not see who held the lease or why, so he could not decide whether to wait, ask them or take it. The `isLeasedHere` wait in `stations/prs/rules.ts` carried the fixed label "its lease is with another", although the PR's lease holder, its delegated verbs and the time it was taken were on hand in the lease book.

## What

- `heldElsewhereOf` (`lib/pr-leases.ts`) now gives each PR leased elsewhere its holder, verbs and `since`; `PullRequest.heldElsewhere` carries that.
- The rules engine's `Rule` gains `says(facts)`, the words for a refusal or wait; `rule`/`wait` default it to the fixed reason, and `evaluateSnapshot` evidence uses it. `isLeasedHere` keeps its id and check; its words name the holder (`holderName`: a session's name, or "the <station> station"), the verbs in parentheses and the age at the PR's read time, e.g. "its lease is with THE-6096 lead (rebase, merge) · 3h".
- `view.ts` `waitsOf` prints `says(pr)`, so the row headline, the desk's Queued note and the lead's mail (which reads `row.waits`) all say it. `actions.prs.view` does not print this wait.
- A row gains `leaseSession` when a session holds the lease; the desk's Queued note offers "Open <session name>", which opens that session like the fixer's "Open it in Workers".

## Comments

- Tests: `stations/prs/view.test.ts` — a session holder with `["rebase","merge"]` taken 3 h ago gives "Pending fix · its lease is with THE-6096 lead (rebase, merge) · 3h" and `leaseSession` sess-1; a station holder names "the backlog station" with no session. Both failed with "its lease is with another" before the fix. `tend.view.test.tsx` — the desk's Queued note shows the words and "Open THE-6096 lead" opens sess-1.
- Size: reload. Station code only.
- Commit: see `fix(prs): name who holds a PR's lease, what for and since when`.

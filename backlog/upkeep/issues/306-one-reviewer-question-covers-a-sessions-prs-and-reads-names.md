# UPK-306 — One PRs reviewer question covers every PR a session asked for the same reviewers, and Brian's own words count for exactly the logins they name

ID: UPK-306
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-425. UPK-303 (R-419) made Pull Requests ask Brian "Request review from X on #N?" itself, but once per PR. warm-toucan requested REDDITARUN and alanpog on #4107, #4101 and #4106 within seconds: three questions. Brian answered "Yes, and Alan too (Tarun is travelling)", and those words were not turned into the logins they name, so the retries for [REDDITARUN, alanpog] were refused on all three.

## What

- A refusal from a session for login set L joins its open, unanswered question for the same repository and L raised within the last ten minutes (injected clock): the station asks again naming every PR ("Request review from REDDITARUN, alanpog on #4107, #4101 and #4106?") and withdraws the old question. Without the withdraw verb, or outside the window, it asks a new one.
- Brian's answer is read into the logins it chooses (`stations/prs/reviewer-answers.ts`): a leading No or another PR's number chooses nobody; otherwise the asked logins he named (all of them on a Yes or a "not X"), plus logins he added, less those after "not". A name counts when it is exactly one person's login (with or without @), display name or first name among the asked logins and the PRs' recent reviewers and requested reviewers; GitHub display names come from one user search. An ambiguous or unknown name records nothing and is reported to the requester ("Brian said 'Alan': alanpog or alan-x?").
- The chosen logins are recorded as Brian's answer source for every PR the question named, and each requester gets one message listing them all. The asks file moves to version 2 (`prs`, `raisedAt`, `chosen`); version 1 files still read.
- The station reads no org member list today, so names resolve among asked and recent reviewers only.

## Comments

- Landed in the commit that carries this ticket (trailer `R-425 · UPK-306`). Tests: `stations/prs/writes.test.ts` (batched Yes, window and login set, "and Alan too", ambiguous Alan, "Not Tarun"; R-419's stay green), `stations/prs/reviewer-asks.test.ts`.
- Follow-up after a security review of 6b20d29, failing closed: a first or display name adds someone only when written capitalized (an exact login always counts), so "will do" never adds a Will; a refusal anywhere ("don't", "never", "not now", "later", "nope") chooses nobody; PRs named in the answer narrow it to those PRs, and "not #N" leaves N out, recorded per PR (`chosenPrs`, asks file version 3; version 2 files reread their PR scope). Tests: `stations/prs/reviewer-answers.test.ts`, the batch-subset case in `writes.test.ts`, the v2 read in `reviewer-asks.test.ts`.

# UPK-129 — PRs fixers do not hold a squash or force-with-lease push a reviewer asked for

ID: UPK-129
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-206. On #3959 the reviewer asked to squash to five or fewer commits and force-push with lease. The fixer did, then held its report for `reaches-someone` and `first-time`. Brian: squashing and force-pushing with lease is not a good reason to hold. `LANDING_JUDGMENT` (`examples/stations/brian/lib/landing-judgment.ts`) carved out posting reviews from "It reaches someone" but said nothing about rewriting the PR's own branch, so a fixer read a force-push as irreversible and a first squash on a repo as "first time".

## What

`LANDING_JUDGMENT`'s "It reaches someone" line now says that rewriting the PR's own branch — a squash, rebase, amend or push with `--force-with-lease` that a reviewer, a person or the station's rebase rule asked for — is part of the requested work and never a reason to hold under that criterion or the first-time one; hold only when it drops or changes someone else's commits. The fix brief uses the shared judgment and restates no criteria of its own. `landing-judgment.test.ts` asserts the sentence.

## Comments

Landed in the commit that adds this ticket.

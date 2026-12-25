ID: PULL-11
Status: backlog
Landed:
Type: task
Created: 2026-12-25
Project: pull-requests

# A repository with many open pull requests costs Tend no more to watch

**Why**: Tend's looks share one listing of a repository's open pull requests
(PULL-9), of at most 300. A pull request past them is read directly, at
about the cost from before: some 2,750 points an hour for 26 quiet drafts.
The clock that enforces holds may use the calls kept in reserve, and with 26
waiting pull requests there it took the reserve from 450 to 113 in 20
minutes.

**What**:

- One query fetches the listing's fields for all pull requests that are
  looked at and not listed, instead of one full read for each.
- The clock that enforces holds reads through the same listing, so the
  reserve lasts until the allowance is back.
- The test's GitHub sorts its listing by last update and names at most 100
  ended pull requests, as the real one does.

**How to verify**:

- 26 quiet drafts behind 300 newer pull requests cost about what they cost
  in a small repository.
- 26 waiting pull requests there, with 450 calls left: a person's own act
  still goes through an hour later.

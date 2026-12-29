ID: PULL-23
Status: backlog
Landed:
Type: feature
Created: 2026-12-28
Project: pull-requests

# No card has a single answer

**Why**: A card whose only answer says that the person does the work asks
nothing. It hands them a chore.

**What**:

- When GitHub takes a pull request out of the merge queue, Tend finds out
  why, has it repaired or tries again.
- Tend replaces a Reviewer that ended, and looks on GitHub itself whether a
  review was posted.
- Work nobody goes on with, and a wait that cannot end, become a question
  with two real answers.

**How to verify**:

- Drop a pull request from the queue with and without a reason: no card
  comes, and it lands or its Tendy gets the reason.
- Go through every card the toolkits can raise: each has two answers, and
  none says that the person does the work.

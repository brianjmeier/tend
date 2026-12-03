ID: AFTER-154
Status: needs-triage
Status was: todo
Type: task
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# What the Reviewers garden build leaves

**Why**: 1 Dec (FD-R304): three isolated reviews, the design look and the trials of AFTER-106 left these as "may wait". None posts anything the rulings forbid.

**What**:

- A held approval has no press anywhere until the person chooses the board `reviewers.review` for the Reviewer role in that garden. Either the garden's board says so in plain words while it is not chosen, or a part may name the board its Tendy starts from.
- If the daemon stops between claiming a post and making it, and the author never pushes again, that commit stays claimed: every post and press there answers "being posted already" though a review is owed.
- A review request sent to a team he is on is not seen as asking him (only users are read).
- When GitHub cuts its list of checks short, the fixed line can name too few failing checks.
- A renamed author drops off the list of authors who get the closer look (the list is kept by login).
- A record kept in an older shape counts as new; the shape must not change without a decoder.
- A Reviewer the person started with Auto Review off gets no letter when its new commit conflicts or fails; its row reads "Being read" meanwhile.
- After he posts a held approval, the Reviewer and its card stay up to five minutes, until the next look ends it.
- A held card does not say how long it has waited.
- The held card no longer links to the pull request on GitHub (the title is drawn as plain words).
- Placeholder defaults remain on paths that do not post; four commits were not test-first.
- Not tried on a weak model: a listed author whose change also has a real reason to hold; the letters a Reviewer gets when it waits, may go on, or is stopped; the closer-look sentence in the brief.
- Not proved: anything on a real GitHub; the real daemon's store update under two writes at once (read from the code); a throwing call giving the claim back.

**How**: Small, in the toolkit, except the first (a general SDK piece if the second way is taken). The trials follow the folder `reviewers-TRIAL` beside the worktrees.

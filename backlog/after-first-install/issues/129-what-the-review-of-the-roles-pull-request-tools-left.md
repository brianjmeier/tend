ID: AFTER-129
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the review of the roles' pull-request tools left

**Why**: 30 Nov, the isolated review of "Fixers and Reviewers hold the pull-request tools nobody holds" (AFTER-126) found four things that do not stand in the way of the first run of his pull requests and were left out of its fix round (FD-R279).

**What**:

1. The person's words are tied to the pull request. Today, with Safety on, any line he typed that the reviewing model quotes lets a merge, a close or a review on GitHub through for a Tendy that does not hold the pull request; whether the line is about this pull request is the model's judgment. Code decides it: the quoted line must name the pull request's number or link, as a review request already needs his words.
2. A toolkit's handing code posts a review only on the pull request it handed.
3. The check of who holds a pull request and the act on GitHub are one step, or the act is refused when the holding changed in between (a leave by the garden's head, the holder ended, his own take).
4. A Fixer whose pull request was closed by someone else is told, in one fixed line, and stops pushing to it.

**How it is proved**: A test on the pretend GitHub for each: a line of his that names no pull request lets nothing through; a handed part naming another pull request is refused; a holding that changes between the check and the act refuses the act; after a close by his press the Fixer on it reads the line and its next push is refused in words.

**Ref**: FD-R277, FD-R279. `role-pr-tools-REVIEW.md` findings 4 to 7 beside the worktrees; `toolkits/pr/holder.ts` (`sourceOf`, `actRefusal`), `toolkits/pr/reviewing.ts` (`mayReview`), `toolkits/pr/landing.ts` (`close`), `toolkits/safety-rules/judging.ts`.

## Joined from AFTER-154: What the Reviewers garden build leaves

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

- 3 Dec, 10:43: the first real use, in Brian's own garden for reviews (he asked for its conversation to be read). It could start no Reviewer at all (AFTER-262). What its Gardener told him a Reviewer lacks against the old Reviewers station, each to be checked against AFTER-106 before it is built: a review goes to GitHub at once, with no way to draft it, hold it or ask him first; only approve or ask for changes, in a body, with no comment-only verdict and no comments on lines; a new head is reviewed again only when someone says so; the security and leanness passes of his review skill are not in the role; a Gardener cannot see which pull requests another garden's Fixer holds; no setting caps how many reviews run at once; and a Gardener can start only a Builder, a Fixer or a Gardener besides, so its way round was a Builder that drafts on its board and posts nothing. The setup questions it asked him stand open in that garden: which pull requests, post at once or hold, start by itself or on his yes, how many at once.

## Joined from AFTER-277: What a Reviewer's real verdict leaves open

**Why**: The fix that makes a Reviewer's verdict count on GitHub (AFTER-275) was read by an independent reviewer. What it found and what did not have to hold up the fix is kept here. The first item is his to rule.

**What**: One by one, each closed or ruled out.

- **A second way to an approval in his Reviewers garden, past its hold.** Every Gardener holds `pr.startReviewer` (FD-R432). The head of a garden that carries his Reviewers toolkit can start a Reviewer that way, and that Reviewer's approve is now a real approval under his login: the toolkit's list of authors and its three reasons to hold are not read on that path. Before, the same path could only comment. His ruling of 3 December says any Reviewer; his ruling of 30 November says that garden's rules are kept by code. His to say which holds there. Two ways to close it if he wants it closed: that garden's head does not carry `pr.startReviewer`, or the toolkit takes over the tool in its garden.
- **Such an approval takes a pull request out of that garden's intake**, once GitHub reads it as approved and the author pushes again; a request for changes does the opposite and enrols every new head until his login approves (`tests/own/toolkits/reviewers/intake.ts`). Read, not run.
- **A request for changes under Tend's login shuts Tend's own merge gate until that login approves.** The Fixer is told of it at the head. A dismissal from his own account does not open the gate, though the gate's words say a person's dismissal does (`toolkits/pr/gates.ts`). No tool an agent holds ends it but a later approval by a Reviewer or by `pr.review`. Not new in kind: his own `pr.review` request for changes does the same. No loop was found.
- **An approval under his login counts on GitHub and not in Tend's own `approved` gate**, which counts only people other than the author and Tend.
- **When GitHub refuses a review, its reason is dropped**: the caller reads "unreachable" with the status and may try again, to the same refusal. Shared with `pr.review`. The write of a review request already hands the reason back (`toolkits/github/writes.ts`); the same could serve here.
- **No bench refuses a verdict on one's own pull request**, so no test covers that refusal.
- **His step-back toolkit now counts these requests** among the heads where changes were asked (`tests/own/toolkits/step-back`). Read, not run.

**How**: Read each against `toolkits/pr/reviewing.ts`, `gates.ts`, `owes.ts` and his Reviewers toolkit as they stand.

**How it is proved**: Each item closed with a failing test first, or ruled out in a dated line here.

- 3 Dec, 16:42: filed as AFTER-275 landed (FD-R543). The review is `reviewer-verdict-REVIEW.md` in the lead's side folder.

## Comments

- 4 Dec: joined from AFTER-154, AFTER-277, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."

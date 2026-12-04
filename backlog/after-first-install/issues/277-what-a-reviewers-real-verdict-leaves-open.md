ID: AFTER-277
Status: wontfix
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# What a Reviewer's real verdict leaves open

**Joined into AFTER-129** (What the review of the roles' pull-request tools left) on 4 Dec. Its items are carried there; this file stays as the record.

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
- 4 Dec: joined into AFTER-129. Brian, 4 Dec: "Merge the 16 into 9."

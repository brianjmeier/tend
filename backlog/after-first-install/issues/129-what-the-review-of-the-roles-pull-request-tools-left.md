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

## Comments

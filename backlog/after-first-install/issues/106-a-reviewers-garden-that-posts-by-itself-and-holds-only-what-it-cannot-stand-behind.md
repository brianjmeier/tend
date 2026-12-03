ID: AFTER-106
Status: in-review
Status was: doing
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A Reviewers garden that posts by itself and holds only what it cannot stand behind

**Why**: 30 Nov, on the plan page for the garden: "if the agent is going to request changes, it posts. It never holds. It can only hold an approval if it couldn't convince itself the pr is safe, or it touches very critical code and/or has deployment hazards or prework." and "I should not see the button, I should need to click inside to get informed". Then, with the open points ruled: "you are green to build this after home". The example toolkit in `tests/own/toolkits/reviewers` starts a Reviewer for every open pull request whatever its state and posts a comment.

**What**: Built in this order, each part on invented pull requests on a scratch daemon before main.

1. What code decides, with no agent turn: what comes in (other people's open pull requests, not drafts, where a review is wanted: he is asked, the author asks again, an approval is missing, his change request stands); one fixed line for conflicts or failing checks, and no Reviewer until it clears; one claim per head; a real approval or request for changes pinned to the commit that was read; nothing posted on a head that moved; a second read covers what changed.
2. The hold: changes asked posts by itself. An approval is held for three reasons only (not shown safe, very critical code, a deploy hazard or a step needed first) or because the author is on the list, and code leaves the author one fixed line. A held card has one press, and it leads in. One "Auto Review" toggle, no limit on how many run.
3. The review as a board of pictures: what it solves, how, how it is tested, what happens when it deploys, what was checked, numbered weak spots with the same number on the picture and its card, a remark on any picture, and the Tendy's composer.
4. The list of authors who get the closer look, on the board and for the Gardener through the same two tools; adding picks among the repository's authors.

One garden, one repository. It runs on its own Fallbacks map (his: Pi on the key tagged `theo-automations`, Kimi K3.1 Pro high, never Claude Code), which is his setting and not in this ticket.

**How it is proved**: Through the toolkit's tools on a daemon with a pretend GitHub holding invented pull requests: each case of part 1 by what is posted and whether a Reviewer started; each reason to hold and each case that must not hold; a listed author; the board drawn wide and narrow and looked at. Not proved by tests: a real pull request. Auto Review stays off on his install until he turns it on.

**Ref**: FD-R236, FD-R238. The old station's rules, read from its code, are in `reviewers-OLD-RULES.md` beside the worktrees. The drawing is the plan page he commented on. Ruled (FD-R243): the list holds an approval for every pull request of a listed author.

## Comments

- 30 Nov: deadline 1 Dec (FD-R273): "I would love to prioritize it because others are going to need my review. What about tomorrow as a deadline?" First after the install; parts 1, 2 and 4 before part 3.

- 30 Nov: `pr.review` now refuses an approval that is not his press or his words (AFTER-126, FD-R279). This ticket's hold rules are what opens an approval to the garden's own code; a change request and a comment already post from a toolkit's handing code.
- 30 Nov, later: corrected by him (FD-R280), and the line above is withdrawn. "the agent always decides (by itself, with a judgment skill) if a pr is safe to merge or should be held for my eyes to check. This is not decided by code. What is decided by code is that an agent should only hold an approval, not a request for changes." So in part 2 the three reasons live in the Reviewer's judgment skill; code offers a hold for an approval alone and posts a change request always. The list of authors stays in code as ruled (FD-R243).

**Built**: 1 Dec (FD-R304), parts 1, 2 and 4, on the branch `brian/reviewers-garden` (on main since 1 Dec, 07:25, FD-R305), as the toolkit `tests/own/toolkits/reviewers/` with its tests. Not on his install. Left: (a) copy it into his own folder and write its set-up steps (choose the board `reviewers.desk` for the garden's head and `reviewers.review` for the Reviewer role; Auto Review stays off), after an install that carries the two new GitHub facts; (b) the first real pull request read with him watching (FD-R273); (c) part 3, the review as a board of pictures, which needs its own spec and kit parts. What the build leaves: AFTER-154, AFTER-155, AFTER-156.
- 2 Dec, 21:20 (FD-R493): he asked whether he can set it up. What it waited on is done; left: his set-up copy is one file behind Tend's, a first set-up through Home, a first real pull request, and part 3.

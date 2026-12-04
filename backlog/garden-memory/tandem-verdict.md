# Verdict: the reader and the Reviewer in tandem, and the Lookout

Judged 4 Dec 2026 by the session lead. His words: "a reviewer started on its garden that should have a better name than 'watcher'. We should also use a reader and a reviewer agent in tandem so we don't overwhelm the watcher with false positives and creates useless turns. Everything than can be just code and deterministic, should be."

Positions: [reader first](tandem-debate-reader-first.md), [reviewer first](tandem-debate-reviewer-first.md).

| # | Choice | Verdict | Why |
|---|---|---|---|
| T1 | Order | **Reviewer first; code, then a reader, check each finding; only kept findings post.** | Whether a pull request deserves a review is already decided by code (`intake.ts`): a reader first would only be a blinder Reviewer with a turn on every pull request, and its saving rests on approvals nobody ran. False positives reach the author, a new round and memory through `review.post`; they are stopped there. |
| T2 | What code decides | Each finding is one line naming `path:line`, the path among the pull request's paths and the line in a changed hunk; otherwise `review.post` is refused in that turn, naming the line. An approval with no findings posts as today, with no reader. | Both sides: a citation off the diff is refused by code, not judged by an agent. |
| T3 | The reader | The stock `roles/reader`, unchanged, started by the owner (the Lookout or a guardian) beside the Reviewer, once per head and round, holding a new part `reviewers.checker` that fills `pr.unread` (one finding with the lines it cites, cut from the diff by code) and `pr.judge` (the existing verdicts: needs-change and needs-answer keep it, nothing drops it). | Reuses Tend's reader pattern (`toolkits/pr/reading.ts`); no new role, listener, setting or core change. |
| T4 | After the last judgment | Code posts the kept findings under the Reviewer's verdict; holds, authors and Auto Review apply unchanged. An ask for changes whose findings were all dropped posts nothing, and the Reviewer gets one letter with the reasons. | No invented approval (A's strongest objection to itself). |
| T5 | A reader that fails | Ended, refused, or silent past its time: the draft is held for the person, as a held approval is, with why; never posted unchecked, never turned into an approval. | Kept from A: a failure never becomes an approval. |
| T6 | Name | **Lookout** for the garden that watches (today's "watcher" / "head" in code and words); the toolkit keeps **Reviewers**. | Both sides. Pairs with its listener `look` and with "guardian" (one spots, one guards); collides with no Tend word. Renaming the toolkit would churn setting ids and stored keys. |

Turns, per both tables: a clean pull request costs one Reviewer turn; one with a real finding a Reviewer and a reader; a false positive a Reviewer, a reader and nothing public.

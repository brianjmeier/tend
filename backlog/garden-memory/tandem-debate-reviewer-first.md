# Position B: the Reviewer drafts, code and a reader check each finding, and only kept findings post

## 1. The tandem

**Who is overwhelmed today.** Not the head: it takes no turn (tests/own/README.md:244). False positives leave through `review.post` → `pr.review` (index.ts:782). The only thing standing against them is prose: "A finding is something you checked" (roles/reviewer/index.ts:3). They land on the author, whose reply or re-request is an ask (intake.ts:73,85-99): a new round and a new Reviewer read. They also enter memory ("the review's first lines", README:238), where the next pick and the next Reviewer read them. So they must be stopped *before* the post.

**Order, and what code decides.**
1. On `review.post`, `postOf` (index.ts:853) first runs a pure `findings.ts`. It splits the words into one finding per line, as `post.says` already asks (index.ts:51). Each finding must name `path:line`, the path must be among the pull request's paths (`pathsOf`, index.ts:354), and the line must fall in a changed hunk. If a finding fails, the call is refused with that line named. The Reviewer fixes it in the same turn.
2. An approve with no findings posts as today: no reader.
3. Otherwise code keeps the draft (`Kept.draft`) and answers "kept; each finding is checked before it posts". The owner (head or guardian) starts one reader beside the Reviewer, as `take` starts Reviewers (index.ts:660), once per head and round.
4. That reader is the stock `roles/reader`, unchanged. A new part, `reviewers.checker`, fills the reader's open tools `pr.unread` and `pr.judge` (supported: packages/tend/src/admission.test.ts:290-301). `pr.unread` shows one finding plus the cited lines, which code cuts from the diff. The existing verdicts apply (toolkits/pr/record.ts:44): `needs-change` and `needs-answer` keep a finding, `nothing` drops it. The part's skill asks one question: does the quoted code bear it out, and does it ask the author for work?
5. On the last judgment (the pattern of reading.ts:197), code posts the kept findings under the Reviewer's verdict. Holds, authors and Auto Review apply unchanged (index.ts:860-866). If every finding of an "ask for changes" was dropped, code posts nothing and mails the Reviewer once with the reasons. Code never invents an approval (README:226).

**Turns**
| PR | B | A |
|---|---|---|
| clean | Reviewer 1 | reader 1 + Reviewer 1, or an approval nobody tested |
| one real bug | Reviewer 1 + reader 1 | reader 1 + Reviewer 1 |
| one false positive | Reviewer 1 + reader 1 + Reviewer 1; nothing public | reader 1 + Reviewer 1, and the Reviewer's own false positives still post |

Today the false positive costs Reviewer 1, a public comment, an author round, Reviewer 1 again, and a polluted memory.

**New in B:** a pure, TDD'd `findings.ts`, `Kept.draft`, the part `checker` with one skill, and three lines in words.ts. No new role, listener, setting or core change.

**Against A.** A answers a question code already answers. Whether a PR deserves a review is decided by intake.ts with no turn, and the rule is "If code can decide it, code decides it". What is left for A's reader is a blinder Reviewer (no worktree, no tests) costing a turn on *every* PR. A cheap model rarely returns an empty list, so the gate rarely saves anything; on an empty one A either approves untested or starts the Reviewer anyway. A also lets the weaker agent set the Reviewer's scope, which breaks "a tool assists, never takes over". Worst, A does nothing about the Reviewer's *own* false positives, the ones that reach the author.

**Against B, answered.** "A tool-less reader cannot verify truth." Not all of it; but given the cited lines it drops claims the code contradicts, speculation and linter noise. Deeper truth stays with the Reviewer, who holds the worktree.

## 2. The name

**First choice: Lookout.** To a person on the board, it spots each pull request and calls it to the right guardian, or takes it itself. To an agent, it is one plain word that collides with nothing (Gardener, Home, guardian, `gate`, `reviewers.watch`, pr's `watching`). Rename `watcherOf`, `Pull.watcher` and `WATCHER_ENDS`.
**Fallback: Usher.** Truer to the picking, but odd for one that takes the review itself.
**Toolkit:** keep **Reviewers**. Guardians carry it too (README:253); renaming churns ids and stored keys for no gain.

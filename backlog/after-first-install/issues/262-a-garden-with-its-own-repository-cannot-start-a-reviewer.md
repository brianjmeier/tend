ID: AFTER-262
Status: done
Landed: 8348bdf81f
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A garden with its own repository cannot start a Reviewer

**Why**: Brian, 3 Dec: "I tried to create the reviewers garden and it didn't work, I knew that would happened but I found other issues, I'm particularly concerned by the "no repo" issue." A garden inside Home had its repository chosen for it, and Tend said so by mail to its Gardener. `pr.startReviewer` was then refused with "This garden has no repository chosen … choose one with garden.chooseRepository, garden "own" …", and `garden.chooseRepository` with `own` was refused with "… already works in …: changing it is the person's, on …'s board". He chose it again on the board and the start was refused the same way. Two parts of Tend disagree on whether the garden has a repository, and the refusal sends the Tendy to a call that cannot pass, which he ruled out on 2 Dec.

**What**: A Tendy that heads a garden starts a Reviewer on a pull request of the repository its garden works in, its own or the one from above. No refusal of `pr.startReviewer` names a call that is refused in that state. One owner answers which repository a garden works in.

**How**: `toolkits/pr/reviewing.ts:30` reads the repository as an ordinary setting. A toolkit's setting is read at the garden the caller stands in (`apps/daemon/src/runtime/index.ts:636`, `standsIn` in `packages/tend/src/ports.ts:47`), which for the Tendy heading a garden inside Home is Home. The garden's repository is kept at the id of the Tendy that heads it (`worksOf` and `chooseRepositoryFor`, `apps/daemon/src/compose.ts:728`), and the Reviewer is started in that Tendy's own garden. So the check reads Home's repository: with none there it refuses for ever, and with another there it compares the pull request against the wrong one. The tests ran only on the fake garden, where the setting is one map for every garden while the choice is kept in another, and no test starts a Reviewer on the real daemon. The fix: the toolkit asks what `tend.repositories()` answers as `works`; the fake stops answering what the daemon would not, by a rule in the shared contract; a sweep of every read at the caller's standing garden is reported, `fetched` among them. Brief: `reviewer-repo-BRIEF.md` in the lead's side folder.

**How it is proved**: Tests failing first with the words he saw: on the fake garden and on the real daemon's bench, a Tendy heading a garden with its own repository and none at Home starts a Reviewer; with another repository at Home, a pull request of the garden's own starts one and one of Home's is refused naming the garden's own. One test per state that has refusal words, each checking the Tendy can do what the words say.

- 3 Dec, 10:43: filed with its cause from his Reviewers garden's conversation, read on his word, and a builder started on it the same hour (branch `brian/reviewer-repository`): he said this one concerns him most, and by his rule a concern is a defect to fix now. His to overrule.
- Also seen there, for the builder to report on: a garden's name ending in "s" gets "s's" in these words.
- 3 Dec, 11:00: built on `brian/reviewer-repository` (head cf6d9704cf, the failing tests in 7077e62742): the bench test failed first with the exact words he saw. The toolkit takes `works` from `tend.repositories()`; the fake reads the repository at the garden the caller stands in, as the daemon does, under a new rule of the shared contract. An independent review is reading it, since it decides which pull requests a Reviewer may post on. The wider rule the sweep found is AFTER-267.
- 3 Dec, 11:03: the independent review says it may land: nothing refused before is allowed now but the garden's own repository, and with the fix taken out the daemon test fails with his words. Its two follow-ups are on AFTER-267 (a narrower read) and AFTER-266 (one more drift of the fake).
- 3 Dec, 11:58: on main, 8348bdf81f.

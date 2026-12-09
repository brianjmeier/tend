ID: PLUG-31
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-30
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# A Reviewer takes a change by assign and leaves a typed review

**Why**: The Reviewer only knows GitHub. Since the `review` toolkit left with handing (`7f6db89306`), `pr.startReviewer` is its one way in and `pr.review` its one way out (`roles/reviewer/index.ts:3,7`, `toolkits/pr/reviewing.ts:90-118`). In Brian's gardens on 8 and 9 Dec this broke the review loop at each edge. `pr.review` refused the loop's Reviewers ("not yours to review, as pr.startReviewer did not start you on it"), so they left their verdict with `garden.leaveResult` as a free word. The loop compared that word to `"approve"`. The Reviewers wrote `"approved"`, so no approval moved a Builder on. `review-loop.handIn` started a Reviewer inside a 60 s call with `once: null`, so each retry after a timeout started another one. Every flow that wants a review today starts its own Reviewer role and reads its own verdict words. Brian: "The reviewer should know what to review from and how to post a review. Again, generically."

**What**: A `review` toolkit with one way in and one typed result out. It has the same shape as the Builder's unit (PLUG-30): one assign, one typed result, a `then` that receives the result, and a read of the kept result.

- **In.** `review.assign { key, role, change: { repository, base, head, from }, round, against, then }`. It is called by a seam's code or by the person. No role picks it, so a Tendy's own call is refused as unpicked.
  - `key` names the change.
  - `role` is a role that picks `review.post` and works in a reading.
  - `base` and `head` are commits.
  - `from` says where the head is fetched from: the garden's clone, or named remote refs.
  - `round` counts from 1. A higher round at the same head asks for that head to be reviewed again.
  - `against` says what the change was for.
  - `then` names the tool that receives the review, or null.
  - A repository other than the garden's is refused, because a reading is always of the garden's own repository.
- **Out.** The Reviewer's last act is `review.post { head, verdict: "approve" | "changes", summary, findings: [{ path, line, body }] }`. `head` is the commit it reviewed. `review` declares `results: ["post"]` (PLUG-30). A review in any other shape is refused in words and nothing is kept. That covers:
  - a verdict outside the two;
  - `changes` with no finding;
  - a finding with no path, a line under 1, or a blank body;
  - a blank summary;
  - a caller with no assignment.

  A head that is not the newest one assigned is also refused, and the words say where the checkout stands now.
- **Retried reviews.** A review identical to the kept one at the same head and round is answered with the kept review, and `then` does not run again. A different review for a head and round that already has one is refused in words. So a Reviewer whose `review.post` went through `then` but timed out on its side can retry (gap answer 17).
- **One Reviewer per change, kept across rounds** (ruling 2). Assigning a new head under the same key goes to the same Reviewer. Its checkout moves to the new head, and it is told to check each earlier finding there first. Assigning the same key, head and round again starts nothing and answers the same Reviewer, whoever calls. If the kept Reviewer has ended, the next assign starts a new one, and its brief carries the earlier findings.
- **Owed.** PLUG-30's finishing owes `review.post` for the newest head and round: one reminder naming `review.post`, then trouble. `review` builds no owing of its own, and `garden.leaveResult` from a Reviewer is refused with words naming `review.post`.
- **Then.** The Reviewer never sends its review onward. `review.post` hands it, inside the same call, to `then` as `{ key, change, round, review }`. A refusal there reaches the Reviewer, and it tries again (gap answer 17). The review is kept on the assignment only once `then` takes it. It is also left as the Reviewer's last result for the board. With `then: null` the review is only kept.
- **Read.** `review.reviewed { key }` answers `{ reviewer, change, rounds: [{ head, round, review | null }] }`, the kept reviews in order, or null for a key never assigned. It is kept after the Reviewer ends.
- **No GitHub.** The Reviewer knows no GitHub: `pr.review` leaves its role. `pr.startReviewer` becomes `pr.assignReview { owner, repo, number, role, round, more, then }`. It assigns a pull request's change. With `then: null` it receives the review itself and posts it on the pull request. That is the default when the change has a pull request. `pr.startReviewer` stays only for the Lookout's Reviewers, until PLUG-38.
- **Parent and telling.** The Reviewer is started under the caller's Tendy, as today. It starts with `tells: "nobody"`, because its review goes to the seam and should not wake its parent on every result.

Not here: rewriting the review loop around the units (PLUG-32, ruling 4). This ticket changes the loop only so it compiles and its tests pass. Moving the Lookout's Reviewers onto `review.assign` is PLUG-38, and Upkeep's Reviewer is PLUG-39.

**How**: A new shipped toolkit, `toolkits/review/`. It does not import `pr`.

**The assignment.** The store keeps one assignment per key, with:
- the change, role, `against` and `then`;
- the Reviewer, and the number of starts so far;
- the heads and rounds assigned;
- the review left for each.

`assign` claims or updates the assignment in one `tend.store.update`, as Upkeep claims its starts.

**Starting.** When the claim finds no live Reviewer, `assign` starts `role` with:
- `parent`: the caller's Tendy;
- `name: null`;
- `once: "<key>#<n>"`, where n is the start's number;
- `reads: { kind: "commit", commit: head, from }`, using `ReadingFrom` (`packages/world/src/index.ts:469`);
- `tells: "nobody"` (both values in `TELLS`, `packages/protocol/src/procedures.ts:152`).

It keeps the answer in one more update, and a refused start is kept too, so the next assign starts again. Today's start takes `once` from its caller, `name: null` and `tells: "starter"` (`toolkits/pr/reviewing.ts:110`).

`tend.start` answers only after the checkout and the launch (`apps/daemon/src/tendies/index.ts:891`, `900`). So `assign` cannot answer at once while it starts. The claim and `once` make a retry safe instead:
- A retry by the same caller waits for the start under way and gets its answer (`startOnce`, `apps/daemon/src/runtime/index.ts:338-357`).
- Another caller that finds the claim with no Reviewer yet starts nothing and answers that one is starting. `once` alone is per caller (`scopeOf`, 362-365).
- A new number is needed after an end, because an ended Tendy's key starts nothing more (`packages/tend/src/once.ts:34`).

**A new head or round under a kept key** starts nothing. `assign` sends it with PLUG-30's `tend.assign(reviewer, words)`, which mails the Reviewer once for that head and round, with `against` and its earlier findings, and reopens finishing's round in the same act. When the Reviewer is idle, `tend.moveReading` puts its checkout at the new head (as `reviewing.ts:146` does today). The daemon already puts a reading back at its pin before each turn (`readIn`, `apps/daemon/src/tendies/index.ts:2395-2404`, run from `ready` at 2508), and `moveReading` moves the pin (2406-2422). When the Reviewer is busy, the checkout is not moved under it. Its `review.post` of the older head is refused and moves it then.

**Posting.** `post` checks the shape with the review toolkit's own check. pr's `inputRefusal` (`toolkits/pr/review.ts:24-29`) stays in `pr` for the person's press. `post` then calls `then` with `tend.call` inside the Reviewer's call. A call made by toolkit code is admitted through its outer call (PLUG-27, `packages/tend/src/admission.ts:41`), so no role picks a receiving tool, and a Tendy's own call of one is refused as unpicked. The caller stays the Reviewer, so each receiving tool refuses a review whose caller is not the Reviewer it assigned under that key. After `then` answers done, `post` keeps the review in one update and calls `tend.leaveResult(verdict, summary)`.

**In `pr`:**
- `pr.startReviewer` (`reviewing.ts:90-118`, registered at `toolkits/pr/index.ts:37`) becomes `pr.assignReview`. It keeps today's checks: the garden's own repository, an open pull request, not a fork (99-109). It reads the base and head, and takes `from` as `readingAtHead` does (80-88). It assigns under the pull request's link with `round` and `more`.
- `against` is the link and `more`, never the title or description. Today's brief carries nothing the author wrote (`toolkits/pr/reviewing.test.ts:105`), and the Reviewer reads them with `pr.view`.
- With `then: null` it assigns with `then: "pr.reviewed"`, a new pr tool. With a tool named, it assigns with that `then`, and that tool posts or holds the review (PLUG-38's Reviewers tool does).
- pr keeps, per key it assigned, the pull request and the Reviewer that `assign` answered. `pr.reviewed` reads that, never `jobKey`/`jobOf`. `jobKey`/`jobOf` per Tendy (55-60), the check at 135-137 that `pr.review` makes of a Tendy, and `endReviewing` (163-165, called at `toolkits/pr/index.ts:61`) stay unchanged only for `pr.startReviewer` and the `pr.review` its Reviewers post through (`tests/own/toolkits/reviewers/index.ts:817-823`). PLUG-38 removes them.
- `pr.reviewed` refuses a key pr did not assign, or a caller that is not its Reviewer. It then does what `byItsReviewer` does after its gate:
  - the head-moved check against GitHub (141-148). When the head moved, it calls `review.assign` with the new head and refuses in today's words.
  - the posting with `OWN_PULL` (122-126, 22).
- The mapping onto `VERDICTS` (`review.ts:9`): approve becomes `"approve"` and changes becomes `"request-changes"`, which `EVENT` (13) sends as APPROVE and REQUEST_CHANGES. The summary becomes the body, and findings become `LineComment`s (15).
- `pr.review` (`toolkits/pr/tools/writes.ts:51-62`) stays for the person's press (`byThePerson`, `reviewing.ts:128-133`) and for toolkit code. No role picks it now. It keeps its head check for every caller, it no longer leaves a result (150), and its `says` no longer names `pr.startReviewer` (52).
- The Gardener holds `pr.assignReview` in place of `pr.startReviewer` (`roles/gardener/index.ts:17`) to pass on a review the person asked for, with `then: null`. The Gardener calls pr's tool, and pr's code calls `review.assign`, so the seam resolves the Reviewer, as a head's `review-loop.start` does for a Builder.

**The Reviewer role** (`roles/reviewer/index.ts:7`) drops `pr.review` and gains `review.post`. Its words (3, and the skill's description at 9) change:
- its checkout stands at the head of the change it was assigned;
- it reads the change against the base named in its brief;
- it leaves its review with `review.post`;
- on a new head or round, it checks each earlier finding first.

`pr.view` and `pr.logs` stay as readers. A pull request is named only in `against`, when `pr` assigns.

**What each consumer reads today, and after:**

- **Review loop** (`tests/own/toolkits/review-loop/index.ts`). Until PLUG-32 deletes `review-loop.handIn` and `loop-builder` (ruling 4), only what must compile changes: `reviewed` (145-155) calls `pr.assignReview` with `round: 1` and `then: null` in place of `pr.startReviewer`. The Reviewer's last result then reads `approve` or `changes`, which `verdictThen` (181-188) already compares to `APPROVE` (21). The loop's behaviour tests move to PLUG-32, where they run on the typed hand-in. Brian's copy of the loop needs the same swap before it loads again; the landing note says so.
- **Reviewers** (`tests/own/toolkits/reviewers`) calls `pr.startReviewer` (`index.ts:334-335`) for `lookout-reviewer`, whose role picks `reviewers.post`, not `review.post`. So `pr.startReviewer` and what serves it stay beside `pr.assignReview`, unchanged, until PLUG-38 moves Reviewers off it.
- **Upkeep** (`tests/own/toolkits/upkeep`) starts its own `upkeep-reviewer` and does not change here (PLUG-39).

`tests/own/README.md` (144-146) is updated to match.

**How it is proved**: Plain `bun test`s, each under 2 s, with IO from the world fakes.

- `toolkits/review/index.test.ts`, on the fake garden:
  - Assign starts one Tendy in the named role under the caller, its checkout at the head (`g.standsAt`), telling nobody. Its brief names the base, the head and `against`. Nothing goes over http.
  - A repository other than the garden's, and a role that does not pick `review.post` or reads no checkout, are refused and start nothing.
  - `review.assign` from a Tendy's own turn is refused as not picked.
  - The same key, head and round, assigned twice and twice at once, and by two callers, start one Reviewer and answer the same id.
  - A new head under the same key keeps the same Reviewer. Its checkout stands at the new head, it gets one mail naming its earlier findings, its owed round reopens, and nothing new starts.
  - A new round at the same head gets one mail and nothing starts.
  - After the Reviewer is ended, the next assign starts one new Reviewer.
  - Each wrong shape is refused in its own words and keeps nothing. So is a `head` that is not the newest.
  - The same review posted twice runs `then` once and answers the kept review. A different review for that head and round is refused in words.
  - A refusal from `then` reaches the Reviewer and keeps nothing.
  - With `then: null`, the review is kept and left as the Reviewer's result.
  - `review.reviewed` answers each head and round with its review, after the Reviewer ends.
  - `garden.leaveResult` from a Reviewer is refused with words naming `review.post`.
- `apps/daemon/src/finishing/index.test.ts`: a Reviewer that goes idle owing a review gets one reminder naming `review.post`, and the second time trouble is raised.
- `packages/tend/src/testing/contract.ts`, on both hosts: the `tend.assign` case from PLUG-30 also runs for a `review` assign of a new head.
- `toolkits/pr/reviewing.test.ts`, rewritten:
  - `pr.assignReview` refuses another repository, a closed pull request and a fork, as today's tests at 115-192 do.
  - Its `against` carries nothing the author wrote (as 105).
  - `pr.reviewed` posts approve and changes with their findings as line comments.
  - On one's own pull request it posts a comment with `OWN_PULL`.
  - It refuses a key pr did not assign, and a caller that is not its Reviewer.
  - A pull request whose head moved past the review is refused, and the Reviewer's checkout moves (as 225-231 do today).
  - The person's `pr.review` press still posts.
- `roles/reviewer/index.test.ts` (`PICKS`, 20): the role lists `review.post` and not `pr.review`.
- `roles/openings.test.ts:74`: the Reviewer's description names `review.post`.
- `roles/gardener/index.test.ts:160-169`: the Gardener assigns through `pr.assignReview`.
- Review loop: its existing tests pass with `pr.assignReview` in place of `pr.startReviewer`.
- Reviewers and Upkeep: their existing tests pass unchanged.
- On the daemon's bench (`apps/daemon/src/runtime/test-support/bench.ts`):
  - A Reviewer assigned a second head while it is idle stands at it on its next turn, not at the first.
  - In `apps/daemon/src/compose-listeners.test.ts:1359-1407`, only the Reviewer's call changes, from `pr.review` to `review.post`. PLUG-32 rewrites that describe.

## Comments

- 2026-12-09: filed from the flows spec's units section (Brian: "Take the leans").
- 2026-12-09: aligned with PLUG-30 and PLUG-32: owing is PLUG-30's finishing, a new head reopens the round with `tend.assign`, retried reviews follow PLUG-30's rule, `review.reviewed` reads the kept reviews, and the loop's rewrite is left to PLUG-32.
- 2026-12-09: PLUG-38 (the Lookout's Reviewers) and PLUG-39 (Upkeep's Reviewer) split out so each slice lands on its own; `pr.startReviewer` stays until PLUG-38.
- 2026-12-09: built; differs from the ticket in these ways. `pr.review` still leaves a result for the Reviewers `pr.startReviewer` starts, because the Lookout's Reviewers finish their round through it until PLUG-38. Its `says` no longer names `pr.startReviewer`. `pr.startReviewer` shares its checks with `pr.assignReview` through one `reviewable`. A Reviewer is started with `tells: "nobody"`, so the loop's `reviewed` listener now mails the Builder the verdict itself, and it hears it on the listener's next look rather than on a wake. Under reviewing, the nested `review.assign` and `pr.reviewed` are checked as their caller's, so the daemon test lists them. The `packages/tend/src/testing/contract.ts` case was not added, because that layer cannot import a shipped toolkit. The idle-Reviewer and reminder proofs are one daemon test in the review-loop describe of `apps/daemon/src/compose-listeners.test.ts`, not on the bench, because the bench answers no repository for a garden and `review.assign` needs one: the Reviewer is reminded once naming `review.post`, the second idle asks the person, and once that ask is dismissed a second head moves its checkout before the turn its letter wakes. `review.post` claims its round before it calls `then`, so a post made while another is being received is refused in words. A head given while the Reviewer is in a turn leaves its checkout where it is, and the letter says so; its `review.post` naming that head moves it there and asks for the review again. An assign of any head and round already kept answers the same Reviewer and changes nothing. `pr.assignReview` keeps its `more`, so a round sent on a moved head carries it.

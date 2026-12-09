ID: PLUG-38
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-31
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# The Lookout's Reviewers take changes by review.assign

**Why**: Reviewers (`tests/own/toolkits/reviewers`) starts a `lookout-reviewer` (`REVIEWER_ROLE`, `index.ts:47`) for each head and round (`startKey`, 244; `startReviewer`, 334-335) and moves its checkout itself (`movedUnder`, 773-783). `reviewers.post {verdict, words}` (1290-1295; `postOf`, 896-908) splits findings out of the words one line at a time (`findings.ts:88-96`) and posts through `pr.review` (`reviewSent`, 817-823). PLUG-31 gives every flow one way to assign a review and one typed review back. Reviewers is the last caller of `pr.startReviewer`, which PLUG-31 leaves in place for it.

**What**: The Lookout's look and a guardian's `take` assign through `pr.assignReview` with `role: "lookout-reviewer"`, keyed by the pull request, with `round` from `roundAt` (`intake.ts:90`). So the author asking again reviews the same head with the same Reviewer. `then` is a new Reviewers tool that does what `postOf` does, on the typed review. `pr.startReviewer` goes.

**How**:
- `then` checks each typed finding against the diff's lines as `findingOf` does, then holds or delivers through `pr.review`.
- `reviewers.post` and `postOf` go; `reviewers.hold` and `judge` stay. `lookout-reviewer` (`tests/own/roles/lookout-reviewer.ts:38`) holds `review.post` in place of `reviewers.post`, and its words (6, 22, 32) say so. Its "ask for changes" (`findings.ts:1`) becomes `changes`. `movedUnder` and the round in `startKey` go.
- In `pr`, `pr.startReviewer` and what PLUG-31 kept to serve it go: `jobKey`/`jobOf`, `endReviewing` and the job check `pr.review` makes of a Tendy (`toolkits/pr/reviewing.ts:55-60,135-137,163-165`). That check reads instead the assignment `pr.assignReview` kept for the pull request, so the `then` tool's `pr.review`, made inside the `lookout-reviewer`'s `review.post`, posts. `notYoursWords` (`reviewing.ts:35`) and `NOT_A_TENDY` (51) stop naming `pr.startReviewer`.
- `tests/own/README.md` (210-213) is updated to match. Brian's copy of this toolkit and role changes the same way.

**How it is proved**: Plain `bun test`s, each under 2 s, with IO from the world fakes. In `tests/own/toolkits/reviewers/index.test.ts`:
- A watched pull request's second head, and a second round at one head, go to the same `lookout-reviewer`.
- A typed finding off the diff is refused, as before.
- A typed review that is not held is posted on the pull request through `pr.review`, from inside the Reviewer's `review.post`. `pr` has no `startReviewer`.

## Comments

- 2026-12-09: split from PLUG-31 so each slice lands on its own.

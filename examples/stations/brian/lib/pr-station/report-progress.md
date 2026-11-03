## Report progress

While you work, tell the PRs station what you are doing; it keeps one comment on the pull request up to date for the author and everyone watching. Call `actions.reviewers.progress` when each step starts and again when it ends, in this order:

1. Understand the change
2. Exercise the changed behavior
3. Mutation testing
4. Security boundaries
5. Independent security review
6. Leanness review
7. Architecture and project fit
8. Write the review

Write each line yourself, as yourself: plainly and specifically, what you wondered and what you found. "can another workspace read pdf_chunks through RLS?" says more than "checking security".

```text
actions.reviewers.progress({ pr, step: "Security boundaries", detail: "can another workspace read pdf_chunks through RLS?" })
actions.reviewers.progress({ pr, step: "Security boundaries", done: true, outcome: "no: the policy joins on the caller's workspace" })
```

Report every experiment or check worth sharing, not only the listed steps: one call each, under the step it belongs to, with `experiment` holding your own short `kind` and your own `line` on what you tried and what happened. Try what fits the change: fuzzing a parser, a race between two writers, a property test, a replayed payload, a cold start. Add `counts` when you counted (`caught`, `missed`, `runs`). The comment keeps its leaves for what you tried: an experiment shows as 🍃, and `symbol` may say 🍁 for a mutation result or 🍂 for one that stopped; anything else shows as 🍃. The steps themselves are plain text, and the station puts the one leaf the header carries.

```text
actions.reviewers.progress({ pr, step: "Exercise the changed behavior", experiment: { kind: "scenario", line: "shifted a split's page range by one: did the author's tests notice? yes, 2 failed" } })
actions.reviewers.progress({ pr, step: "Mutation testing", experiment: { kind: "mutation testing", symbol: "🍁", line: "graph-commit.ts:40-88: an off-by-one in the split's end page goes unnoticed", counts: { caught: 11, missed: 1 } } })
```

Mutation testing is required whenever the change has testable logic: run `review-experiments mutate` on the changed lines and report each run's target and how many mutants the tests caught and missed; report each `leaks` run with its seeds or reruns and what it found. When it does not apply, such as a docs-only change, end the step with `outcome: "skipped: <why>"`. When a step could not finish, end it with `outcome: "stopped: <why>"`; it shows with 🍂.

On a re-review, end each step you did not rerun with `outcome: "not rerun: <why> (<what it found last time>)"`, the why in the same words each time: the station folds them into one line, such as "Not rerun, nothing changed since 53dc69d: mutation testing (14/15 caught there), security boundaries, …". End "Write the review" without restating the verdict; the header says it once the review is posted.

Add a step of your own on the spot when the work calls for it, such as "Fuzzing the page-range parser": name it in `step` and the step it follows in `after`; without `after` it goes before "Write the review".

The comment shows what you checked and how the experiments came out, never what you concluded: findings, their count and the verdict stay in your report until the review is posted. An experiment line may say what happened ("1 change went unnoticed"), not what should be done about it. A call marked `finding: true` is refused. Self-reviews report no progress. A line longer than 200 characters is cut.

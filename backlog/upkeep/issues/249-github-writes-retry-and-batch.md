# UPK-249 — A gh write that times out is retried or checked instead of refused, and the PRs station batches its GitHub calls

ID: UPK-249
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-354 (report 209). The PRs station showed "auto-merge on get-theo-ai/monorepo#4175 refused: gh timed out after 15000ms." when GitHub was only slow. `lib/github-budget.ts` gave reads three tries with a growing timeout, but every write got one 15 s try, so a person or the lead had to press again. Each per-PR read and each write was also its own `gh` process, so a pass over ~96 open PRs made one round trip per PR.

## What

- `isRepeatableGitHubWrite` (`lib/github-argv.ts`) names the writes a second ask cannot double: `gh pr merge --auto`/`--disable-auto`, `gh pr ready` (and `--undo`), `gh pr update-branch`, `gh pr edit` with only label flags, the PR body PATCH, a comment edit PATCH, a review dismissal PUT, and a GraphQL document whose every mutation is one of enable/disable auto-merge, ready/draft, add/remove labels, updatePullRequest, dismiss review, resolve/unresolve thread. The budget retries them as it retries reads: 15 s, 30 s, 45 s, with its pauses. An exhausted timeout now reads "gh timed out 3 times, the last after 45000ms.", and the store's `GITHUB_TIMEOUT` knows that wording.
- Writes a second ask could double are checked before they are asked again (`landedOrAgain` in `stations/prs/io.ts`): a review post looks for its `review-effect id=` marker on the PR's last reviews, and a comment counts as landed when it is our newest comment on the PR. Each is asked again only when it is not there, up to three times, with the pause from the station's injected clock. A reply (`writes.ts`) reads its thread's last comment, by `viewerDidAuthor` and its text. A push is not retried.
- A station write in a lane that still times out after its tries tells the lead once per PR, verb and head (`toldWhenSilent` in `store.ts`); a refusal GitHub did answer tells no one, as before.
- A pass reads its changed PRs as one GraphQL request with an alias per PR (`pullsQueryOf`), ten at a time. A chunk that times out, says "something went wrong" or overruns its deadline is read again in halves, down to one PR, which is skipped this pass and keeps what was known, as before.
- Auto-merge on/off and the PR description go to GitHub as one aliased GraphQL mutation per pass and activation (`batched` in `io.ts`, a 50 ms window on the injected pause). Each alias's error fails only its own PR, worded as gh words a GraphQL refusal. Node ids come from the reads the pass already makes (`id` is in the list and detail queries); a PR not read yet costs one lookup for the whole batch.
- Draft switches stay single `gh pr ready` calls: gh skips a PR that is already switched, and how the raw GraphQL mutations answer one is unverified, so a retry of one that had landed could fail. The budget now retries them.

Measured in the fake: five changed PRs were five detail reads and are now one (`batched-reads.test.ts`); three auto-merge switches were three `gh` processes and are now one (`github-writes.test.ts`). On the devbox (~96 open PRs, four list pages), a pass that finds every PR changed was ~96 detail processes and is now ~10. Not measured on the devbox itself.

Tests: `lib/github-budget.test.ts`, `stations/prs/github-writes.test.ts`, `stations/prs/batched-reads.test.ts`, `stations/prs/auto-merge-drops.test.ts` (one lead mail across two ticks), `stations/prs/writes.test.ts` (replies), and `io.test.ts`, `pass-watch.test.ts`, `pagination.test.ts`, `ticks.test.ts` and `facts.test.ts` updated to the batched read and mutation forms.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

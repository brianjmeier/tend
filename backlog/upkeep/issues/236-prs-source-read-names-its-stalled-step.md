# UPK-236 — The PRs source read names the step it stalls on and skips a stalled PR instead of the pass

ID: UPK-236
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-341 (report 138). On dev-brian (alpha.189) three PRs passes in 40 minutes stopped with "reading the source waited past 180 s, so this pass stopped there", and daemon.log never said which read hung. GitHub had budget left (core 4995/5000, graphql 3639/5000). "Reading the source" (`lib/lanes/store.ts` `refreshUnlessResting`) was one step to the tick watch: one GraphQL read of every open PR with all its detail, comment triage, stack checks, the last-read file write, the lease reconcile, the roster read and the state write. Any of them could block, and nothing named it; one slow PR held up every other PR.

## What

- `lib/tick-watch.ts` gains named sub-steps. `step` logs one line when it passes 30 s ("reading the source: the lease reconcile waited past 30 s.") and keeps waiting; `attempt` gives up after 45 s, logs "reading the source: the GitHub read of #2 (graphql pullRequest) waited past 45 s, so it was skipped this pass; the next pass tries it again." and lets the phase go on. A phase that overruns names the step it was at ("reading the source (at the lease reconcile) waited past 180 s"), and `where()` names it too.
- The PRs read is a light list call (`LIST_QUERY`: number, updatedAt, head, base, mergeable, queue, auto-merge, CI rollup) and then a detail read (`PULL_QUERY`) only for a PR whose list fields changed, or whose last detail is over 10 minutes old, four at a time. Each detail read is an `attempt`: a PR that stalls, or whose gh call times out, keeps its last detail (or last facts) this pass and is read again next pass; the other PRs are read.
- The list read, comment triage, merged-parent reads, compares, stack and last-read file writes, lease reconcile and keepers read, roster read and state write are each a named `step`.
- gh children already run under the managed command's own 15 s timeout and are killed on expiry; a test now pins that.

Tests: `lib/tick-watch.test.ts` (step line, overrun names the step, attempt skips), `stations/prs/pass-watch.test.ts` (a stalled PR is skipped while reading the source, the others proceed, the line names #2, the next pass reads it; an unchanged PR gets no detail read), `lib/managed-command.test.ts` (a gh child past its timeout is signalled).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- Not done here: a "source unread this pass" mark on the PR's row; the warn line is the record. After R-335 installs, the new lines name any remaining culprit.

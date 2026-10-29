# UPK-251 — PRs: GitHub calls run four at a time, and a pass that waits in line says so

ID: UPK-251
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-358. On dev-brian a PRs pass hung past 180 s "at the GitHub read of #3646 (graphql pullRequest)" while the same read by hand answered in 0.5 s with quota to spare. `createGitHubCommandService` (lib/github-service.ts) kept one queue and one `active` flag, so every gh call a station made ran one at a time. The devbox telemetry showed waits up to 44.6 s with up to 8 calls in line, each slow call holding the whole line until its 15 s timeout. The lead saw station trouble that blamed GitHub, and the PRs page stopped updating.

## What

- The service runs up to `concurrency` gh commands at once: `GITHUB_CONCURRENCY` (4) by default, overridden by `TEND_GITHUB_CONCURRENCY` in the station's environment. Coalescing of identical reads, the rate-limit gate and R-354's retries are unchanged.
- Writes that name the same PR number (`gh pr <verb> N`, `repos/…/pulls|issues/N…`, a GraphQL `number`/`pr` field) run one after another; reads, and writes to other PRs, take free slots.
- Telemetry: "started" events carry `active`, the count running at start; `waitMs` and `queueDepth` count the line as before.
- `service.line(since)` reports the longest wait among unfinished calls queued since a moment (how long, behind how many, how long GitHub has had it). It reaches the PRs pass watch through `profile.execution.githubLine`. A GitHub step, attempt or phase past its bound now says "it waited 45 s in line behind 6 GitHub calls" or "GitHub was slow, taking 180 s to answer". Steps that are not GitHub reads keep their old words.

Tests: `lib/github-service.test.ts` (four reads start while the first is held; a fifth waits for a slot and its start reports its wait; same-PR writes run in order while a read of that PR does not wait; writes to other PRs run side by side; identical reads coalesce; the line names a wait and GitHub's own time), `lib/tick-watch.test.ts` (a PRs read behind slow calls says it waited in line; a slow GitHub says so; a file write says nothing of GitHub).

## Comments

- Landed in the commit carrying `R-358 · UPK-251`. Rebased onto R-354 (UPK-249); retry behavior untouched.

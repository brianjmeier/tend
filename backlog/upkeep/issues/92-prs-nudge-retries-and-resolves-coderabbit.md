# UPK-92 — The PRs nudge retries a failed CodeRabbit answer, resolves on a rate limit, and asks only when CodeRabbit can run

ID: UPK-92
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-152 (report 63). On monorepo PR #3959 the PRs station nudged CodeRabbit at 10-22 20:22:42Z; 17s later CodeRabbit answered "I couldn't produce a complete response to this request. Please try again." Nothing retried for four days. Brian's manual nudge on 10-26 hit "Review rate limited", and his `@coderabbit resolve` approved the PR.

In `examples/stations/brian/stations/prs`, `isAnsweredAtHead` (facts.ts) counted any CodeRabbit comment after the nudge as an answer, so `hasNudgedThisHead` stayed true and `isNotNudgedThisHead` (rules.ts) blocked every later nudge at that head; the work ledger also owed only one `nudge:<head>`. No fact read what the reply said. The nudge lane never checked CI, conflicts or a running CodeRabbit, and `isCiGreen` included CodeRabbit's own status check.

## What

Brian's rules:
1. A failed nudge is nudged again 15 minutes after the failure, at most 3 times; after the third failure the station posts `@coderabbitai resolve`.
2. A rate-limited answer is resolved at once.
3. Nudge only when CI is done and green and the PR has no conflicts.
4. Don't nudge while CodeRabbit is running.

- facts.ts: `replyOf` classifies each CodeRabbit comment at this head as `answered`, `failed` ("couldn't produce a complete response" / "Please try again") or `rateLimited` ("Review rate limited" / "rate limit"). New facts: `reviewBotNudge` (failures at this head, time since the last failure from the injected clock, rate limited, already told to resolve), `isReviewBotRunning` (the `CodeRabbit` status check is pending), and `isCiDoneAndGreen` (every check except `CodeRabbit` is complete and green). The pulls query reads the rollup's checks. A failed or rate-limited answer no longer counts as nudged.
- rules.ts and lanes.ts: the nudge lane also waits for CI done and green, no conflicts and CodeRabbit not running. A retry is due once `REVIEW_BOT_RETRY_MS` (15 min) has passed since the failure, while failures are fewer than `REVIEW_BOT_TRIES` (3). After the third failure or on a rate limit, the lane posts `@coderabbitai resolve` once per head, without those waits. Each ask has its own stamp and ledger obligation: `nudge:<head>`, `nudge:<head>:retry-<n>`, `nudge:resolve:<head>`. A resolve already on GitHub at this head counts.
- store.ts: a last-read file from before this change loads with no nudge history and CI not yet known green.
- README: the nudge bullet and the read facts state the rules.
- Tests (ticks.test.ts, facts.test.ts): a failed answer is retried after 15 minutes and not at 14; three failures lead to one resolve and no fourth nudge; a rate limit is resolved at once; there is no nudge while other checks are running or failing, the PR has conflicts, or the CodeRabbit check is pending; a nudge goes out when the other checks are green and the CodeRabbit check is failed or missing; a real answer still stops nudging; and #3959 replayed (failure, retry, rate limit) ends in the resolve.

## Comments

- Fixed in the commit that adds this ticket (`fix(prs): retry failed CodeRabbit nudges, resolve on rate limit, nudge only when it can run`).
- Follow-up from the commit security review: only CodeRabbit's first comment after each of Brian's asks at this head is classified. Before, any CodeRabbit comment at the head that said "rate limit" (a review of rate-limiting code, say) would have posted the resolve, which approves the PR. Test: unasked or later CodeRabbit words about a rate limit resolve nothing.

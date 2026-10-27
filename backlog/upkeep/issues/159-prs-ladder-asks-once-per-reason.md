# UPK-159 — PRs ladder asks once per reason, offers "Request review from …", and shows why a PR is stalled

ID: UPK-159
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-243 (report 133). On its first passes, R-242's ladder found 9 of Brian's ready PRs (#4094–4100, 4103, 4105) stalled because nobody had been asked to approve them. It raised 9 separate board questions with the same reason ("waiting for approval · no one asked"), none of which offered "request review". Their rows on Needs you read a bare "stalled", because the status column shows only the first part of `stalled · <why> · asked you`. #4094's row showed a whole nginx 502 HTML page as its nudge error. #3997, a draft stacked on the open #3995 that owed a fix, read "stalled 3m". Brian: "what happened here?"

Cause, in `examples/stations/brian/stations/prs`: `ladder.ts` raised one `sessions.ask` per PR (`askOf`), and `ANSWERS` had no request-review answer. `view.ts` headlines led with `stalled`. In `progress.ts`, "Lands after its parent" required `owesNoFix`. `lib/lanes` stored the raw gh error text in `actionError` and counted a GitHub 5xx as a trouble strike.

## What

Brian decided "Nobody, the default is nobody", so there is no automatic request-review rung and no reviewer setting. A ready PR with no reviewer and no approval goes to the ask rung.

- `ladder.ts`: the ladder's pass collects the PRs that reach the ask rung and raises one question per reason. The question lists each PR (number, title, link, when it stalled, what was tried). When a reason already has more than one open question, as with the 9 per-PR asks on the devbox, or when newly stalled PRs share its reason, one new question replaces the earlier ones. Each PR's ladder memory keeps the shared ask id and `replaces` (its own earlier ids), so an answer to an old question still runs for that PR alone. No PR is asked again while its question is open. Answers apply to every listed PR, or only to the PRs it names (`#4095`); a PR the answer leaves out is asked again. The new answer is "Request review from …": free words naming GitHub logins (or org/team), requested through the station's `github.requestReview`, which now sends teams as `team_reviewers[]`.
- `progress.ts`: the reason "waiting for approval · no one asked" is renamed "no reviewer asked". A draft stacked on an open parent waits ("lands after #N") whether or not it owes a fix.
- `view.ts`: stalled rows read `<reason> · <next rung> · stalled 3h`, and asked ones read `<reason> · asked you`. No row reads a bare "stalled".
- `lib/errors.ts` `githubOutageOf` / `isGithubOutage`, used by `lib/lanes`: an error carrying "non-200 OK status code: 5xx", or an HTML page, reads "GitHub answered 502; retrying". It is retried every pass with no strike (attempts unchanged, wait 0) and is never stored with its HTML.
- `memory.ts` / `store.ts`: `LadderAsk.replaces`. Ladder files written before this read with `replaces: []`.

Tests (fake IO, injected clock): `ladder.test.ts` checks that a ready PR with no reviewer is never auto-requested and the ladder asks, offering "Request review from …". Three PRs stalled for one reason raise exactly one question listing all three, and "Request review from bob for all" requests bob on each. An answer naming #4095 acts on it alone. Two open per-PR questions are replaced by one, and an answer to an old one runs for its PR alone. A stalled row leads with the reason, ends with "stalled 0m", and once asked contains "asked you". A stacked draft owing a fix waits "lands after #3995". `lib/lanes/store.test.ts` checks that a gh 502 HTML error retries every pass, is never handed on, and is stored as "GitHub answered 502; retrying" without HTML.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
- Open: Tend has no verb for a station to withdraw a `sessions.ask`. The per-PR questions the new one replaces stay on the PRs lead's board until answered; their answers still run for their own PR.

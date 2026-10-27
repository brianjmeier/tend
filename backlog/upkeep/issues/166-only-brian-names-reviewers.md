# UPK-166 — Only Brian names reviewers: the PRs station and its workers refuse reviewer requests he didn't make

ID: UPK-166
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-252 (report 141). Brian decided the PRs station never requests reviewers on its own ("Nobody, the default is nobody"; R-243). At 19:44Z the devbox PRs lead pressed `actions.prs.fix` on #4098 with the instruction "…then request a human reviewer (REDDITARUN) and report", choosing a reviewer itself. Nothing in code stopped it: `actions.prs.requestReview` (`stations/prs/writes.ts`) took any logins from any caller, `actions.prs.fix` passed its instruction to the fixer verbatim, and a worker's `gh pr edit --add-reviewer` or `gh api …/requested_reviewers` was judged only by the generic rules. No brief said reviewers come only from Brian.

## What

- `lib/reviewer-requests.ts` owns where a reviewer request comes from: Brian's own press, his answer to the ladder's "Request review from …" question, or his reviewer rule (R-246), and the words for each.
- `actions.prs.requestReview` from an agent caller (the lead or a worker) is refused, before GitHub is asked, unless one of Brian's sources on that PR names every login asked for: "Brian chooses reviewers: request one through the ladder's question or his reviewer rule." His own press (caller `user`) requests anyone. The answer carries `source`.
- The store gives each PR's sources (`reviewers.sourcesOf`): the ladder answer it holds (durable across restarts), the reviewer rule that applies to it, and the requests the station made this run. Every request the ladder makes passes its source, and the store logs it.
- Safety refuses a Pull Requests session's reviewer request by hand, in the same words, before the rules: `gh pr edit|create --add-reviewer/--reviewer/-r`, a `gh api` POST to `requested_reviewers` or a `requestReviews` mutation, and a GitHub tool that requests reviewers. Reads and other edits follow the rules alone; other stations' sessions are untouched.
- A fix instruction that asks to request a reviewer still starts the fixer, with "Do not request reviewers; Brian chooses them." appended.
- The fix, guided and revise briefs say in one sentence never to request reviewers (the person names them); the lead's rules say never to request them, nor tell a worker to.

Tests: `writes.test.ts` (no source refused, press, ladder answer bob vs alice, rule tarun vs REDDITARUN), `reviewer-rule.test.ts` (sources from a ladder answer across a restart, and from the rule), `talk-back.test.ts` (the lead's `actions.prs.requestReview` through the station), `presses.test.ts` (the appended sentence reaches the fixer), `briefs.test.ts`, `safety/tend.station.test.ts` (`gh pr edit 4098 --add-reviewer REDDITARUN` and kin refused), `lib/reviewer-requests.test.ts`.

Out of scope: mailing devbox sessions from the Mac daemon by callsign (separate report). The lead may set Brian's reviewer rule on his word (e98b19e); a rule it sets is a source like any other.

## Comments

- Landed in the commit that adds this ticket.

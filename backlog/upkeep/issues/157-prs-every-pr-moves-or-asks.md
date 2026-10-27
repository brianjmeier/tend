# UPK-157 — Every PR of Brian's either moves or asks him: the PRs station enforces a progress invariant with an unblock ladder

ID: UPK-157
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-242 (report 132). PRs stalled silently and each stall was found only when Brian noticed: a stacked draft never readied (R-231), a PR behind its own finished fixer's lease (R-239), a fixer retried forever on a gone checkout (R-236), Running rows that ran nothing (R-232), CodeRabbit down or rate-limited (R-152), drafts on main left sitting. On the devbox at 17:10Z 12 "Your drafts" and 6 "Yours" rows were broken and 8 "Working" rows had station trouble or refused reports with nothing running and nothing asked. Brian: "we should always find a way to either block on a question for me or unblock."

`examples/stations/brian/stations/prs` had no rule that an open PR must progress or ask: `SITUATIONS` in `view.ts` rested "Your draft" and "Yours" indefinitely, waits in `rules.ts` (`isLeasedHere`, `isOnMain`, the review-bot gates) could hold forever, and a trouble gone non-retryable escalated nowhere. Each fix so far patched one path.

## What

- `progress.ts`: `progressOf(pr, me, now)`, one engine table, gives every open PR of Brian's exactly one class: moving (a live worker, a push in flight), waiting with a deadline (CI 2h; the review bot 30 min + 3 × 15 min, R-152's rule; a requested human review `reviewWindowHours` working hours, default 24, `PRS_REVIEW_WINDOW_HOURS`; a press queued 30 min; findings with Workers 4h; a parent landing first), asking (a worker's question, a fix held for Push, the ladder's own question), landing (queued, auto merge on, ready), parked (muted, or parked by Brian's answer), or stalled with the reason and since when. Waits apply only when no fix is owed; a wait past its deadline is stalled. The working hours since the head are a fact the store builds from its injected clock (`reviewWaitedHoursOf`), not a clock read in a rule.
- `ladder.ts`: the unblock ladder, run each loop before the tick over Brian's open PRs, acting only on a PR stalled since the pass before. It takes the first rung that applies and was not tried at this head, recording rung and time in `prs.json.ladder.json` (keyed by PR, reset when the head moves): retry a retryable lane (clearing station trouble); mark a draft on main with green CI ready once self-review landed at its head (`readied`), else start self-review — never on an ADR; skip a review bot past its budget (`@coderabbitai resolve`); start a fixer when a fix is owed, none runs, Fixing is on and it has not given up for good; the named rungs for a lease held by the PR's own session, a freed checkout and a done stack rebase, which pass over: R-239 (UPK-155), R-236 (UPK-152) and R-231 (UPK-153) landed while this was built and settle those by themselves on every tick, so the ladder does not duplicate them; then one `sessions.ask` on the PRs lead's board (waits false) naming the PR, why and since when, and what was tried, assuming nothing changes until answered, once per head. Brian's answer runs by itself: Start a fixer (his own words instead become its instruction), Mark ready (drafts only), Close the PR, Mute it, Park for a day.
- `view.ts`: a stall table after `SITUATIONS`: a PR the ladder saw stalled a whole pass goes to Stuck, state broken, headline `stalled 3h · <why> · <next rung>`; once asked, to Needs you reading `stalled · <why> · asked you`. `explainRow` also returns the progress class and the ladder's step.
- `store.ts` / `station.ts`: the ladder memory loads and saves beside the other side files and rides on each PR as `climb`; `store.climb(asker)` uses the existing presses and writes; the loop asks from the board's PRs lead and reads answers from the board's asks. The lead's skill says the answers run by themselves.
- Only PRs Brian authored and not merged; reviews of other people's PRs are untouched.

Tests:
- `properties.test.ts`: over every generated state of the mine model, `progressOf` gives exactly one class; a stalled PR has a ladder rung that applies, and its drawn row is on Stuck naming why.
- `ladder.test.ts` (fake IO, injected clock): a draft on main with green CI and no self-review (today "Your drafts") starts self-review after one stalled pass and is marked ready once self-review lands at its head; CodeRabbit past its budget is skipped, within it waits; changes requested with no fixer starts the fixer; a lease held by another session passes over the R-239 rung and asks; a trouble retrying cannot fix asks once with the five options, a second pass at the same head asks nothing, and answering Mark ready marks it ready; Brian's own words start a fixer with them; a requested review waits within 24 working hours (weekend and nights not counted) and is stalled past them; an ADR draft with self-review landed is never readied, it is asked about.
- `sync-behavior.test.ts` compares each publish with the row drawn on that pass, since a stalled row now moves to Stuck. Three model checks in `properties.test.ts` that run at 4–7s alone get the 30s timeout their neighbours have.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

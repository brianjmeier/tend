# UPK-160 — PRs reviewer rule: Brian sets "request @login on my ready, green PRs", shown on the PRs page until he clears it

ID: UPK-160
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-246 (report 136). Brian decided the PRs station never requests reviewers on its own (R-243), but wanted a circumstantial way to name one: "today Tarun is reviewing a lot so I would want a circumstantial config to set tarun as the reviewer of all my prs once they are undrafted and green". Nothing told the station who should review, so a ready, green PR with no reviewer could only stall and ask him. His choices (board answer ask:e4b9e105): the rule lasts until he clears it and the PRs page shows it; it covers all his PRs, optionally one project's; setting it applies at once to PRs already ready and green, and to later ones.

Cause: `examples/stations/brian/stations/prs` had no reviewer setting; the ladder (`ladder.ts` `RUNG_ACTS`) had no request-review rung, and requesting a reviewer was only by hand (`actions.prs.requestReview`, or R-243's "Request review from …" answer).

## What

- `reviewer-rule.ts`: `ReviewerRule` {logins, project: {id, name} | null, setAt, setBy}, kept in `prs.json.reviewer-rule.json` (at most one; setting replaces). `ruleOf` refuses a login that is not a GitHub login and a project id Backlog's index does not know. `reviewersByRuleOf` resolves it per PR: none outside its project, never the PR's author.
- `store.ts`: loads the rule, resolves `climb.reviewersByRule` for each PR (`memory.ts` `Climb`), and offers `reviewers.read/set/clear`, re-resolving every PR on change.
- `ladder.ts`: rung `request-review-by-rule` before ask. It applies when the PR is Brian's, open, not a draft, green, with no approval, no requested reviewer and a resolved reviewer, once per head; it runs on every pass whether or not the PR stalled, so a PR turning ready and green gets the reviewer on the next pass. It requests through `answered.requestReview` and records the rung, so `progress.ts` reads the PR Waiting "review asked" (R-242's window) before GitHub shows the request. An open ladder question for that PR whose reason is "no reviewer asked" is let go.
- `station.ts`: `setReviewerRule` {logins, project?} and `clearReviewerRule`, access "user". Set climbs at once, so PRs already ready and green get the reviewer in the same press. (The spec's `reviewerRule.set` / `reviewerRule.clear`: Tend refuses dots in action names, so they are camel-cased like `setGate` / `liftGate`.)
- `region.tsx` / `reviewer-rule-view.tsx` / `presentation.ts`: while a rule stands, the top of the PRs view reads "Reviewer rule: @tarun · your ready, green PRs[ · project <name>] · Clear", and Clear runs `clearReviewerRule`. The page's ⋯ "Set reviewer rule…" opens a ⌘K mode: type logins, pick all PRs or one project.
- `lead.ts`: the PRs lead holds both actions and is told to press them only on Brian's word.
- With no rule nothing changes: nobody is requested and the ladder asks as R-243 has it.

Tests (fake IO): `ladder.test.ts` covers (a) no rule: no request, the ladder asks; (b) set: every ready, green PR with no reviewer gets tarun on the same pass and reads Waiting "review asked", a draft, red-CI, already-asked or approved PR gets nothing, and a second pass requests nothing more; (c) a PR turning ready and green gets tarun on its next pass without stalling; (d) a rule narrowed to project P requests only under P, and unknown projects and bad logins are refused; (e) cleared, nothing more is requested and earlier requests stay; (g) an open "no reviewer asked" question is let go; (h) a login equal to the author is skipped. `reviewer-rule.test.ts` drives the store through the fake world: set requests on the same pass, the rule survives a restart, clear stops it, and refusals change nothing. `tend.view.test.tsx` covers (f): the standing line with Clear while set, none without, and the ⋯ mode setting the rule for all PRs or one project.

Size: reload.

## Comments

- Landed in 3fc0398; the PRs lead's grant for the two actions followed in the next commit, after the sync refused on `ui-actions-agent-callable.test.ts`.
- Open: as in UPK-159, Tend has no verb for a station to withdraw a `sessions.ask`. A "no reviewer asked" question the rule lets go leaves the PR's ladder memory, so the PR no longer reads "asked you", but the question stays on the PRs lead's board; if it lists other PRs, it still stands for them.

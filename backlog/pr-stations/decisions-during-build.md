# Decisions taken during the build

One line each: where the plan was wrong or silent, what was chosen. Anything Brian should look at again is also in `build-report.md`.

- Style ruling: "the PR sheet loses no class" cannot hold literally next to "an unimported lib module's class is absent". The PR sheet drops 34 tokens from 574321d85, none used: 14 appear only in test files, 9 only in `lib/ask-answer.tsx` (only Workers' view imports it), the rest are English words in daemon code (`visible`, `table`, `fixed`) or junk selectors. A script over every station's real import graph found 0 removed classes in any module the view reaches, against 7c30b905f.
- A4: `[prs]` log prefixes in modules with no side at hand (merge-rules, leases, ladder, filings, reviewer-asks) stay; they name pull requests in the daemon log, not a station.
- A4: the `prs` state file names (`prs.json`, `prs.reports.json`, `prs.rows.json`) stay inside each station's own root, as D9 keeps `PRS_*`; the migration then copies by name.
- A4: `UNSPLIT` is named `fixers`, so the old suites read as one station and no `prs` station id stays in the union.
- A4: Backlog's ticket row opens a PR on the Fixers desk unless the ref's `target` names another: those rows come from builders' PRs, all Brian's. The project status read carries each row's station.
- A4: `ui-actions-agent-callable` keeps one entry, Fixers: the UI is one engine and Reviewers' presses are a subset, pinned by `side.test.ts`.
- A3: Reviewers treats a published read older than 10 minutes (or twice the budget floor) as no read, so its lanes wait; the plan said they wait but set no age.
- B3: `leadLadder` is not on `WorkflowSettings` (that type is also what Workers' Settings page decodes, so a required key would become a Workers setting). It lives on `PrStationChoices` in `lib/prs-settings.ts`, which `EXAMPLE_WORKFLOW_SETTINGS` also satisfies; only the PR stations read it (`PrStationSettings = Settings & PrStationChoices`), so Workers' babysitting read needs no made-up ladder. C5's `firstLine` goes on the same type.
- B3: each side owns its lead's skill (`side.lead.skill`); the Reviewers lead's skill lists only its own presses and reads PRs through `actions.fixers.*`. The shared watchPrs sentence is one function; only Fixers' adds the act examples (`resolveCodeRabbit`, `requestReview`).
- B3: a station-trouble headline reads "telling the lead" on both pages, not "the Fixers lead": the row is on its own station's page, and the view has no side at hand.
- B3: "a fixer's spawn names no seat" is structural: workers start through `workers.findOrCreate`, whose input has no seat; no test added for an argument that cannot be passed.
- C1: `lib/commits-only.ts` lands in C1, not C3: C1's refusals need it. A report action has no refs on its caller, so the station reads them from `ctx.sessions` (the daemon's view of its own sessions).
- C1: the first-line brief keeps `HELD_EXPLANATION`: a first-line fixer still asks questions, and a worded question is refused until its `held-ask` section is drawn. Holds are gone from it, so `heldFor` is not spelled there.
- C1: a commits-only session's question offering `push` is refused with `pushed` and `ready`: Brian's Push on it would push with no second pass.
- C1: until C2 lands, `committed` settles as a held fix at Fix ready (Brian's Push pushes it) and `escalate` as a question; a guided session's question or failure settles as the fixer's own instead of waking the fixer (escalationWords is gone).
- C1: the `fixed`-reply refusal lives in `repliesAs` beside the other reply-outcome rules, with `isCommitsOnly` from `ctx.sessions`.
- C2: the second pass settles through the existing fix flow instead of new machinery: the fix assignment stays held (`landing {by: fix, land: false}`), and the station files `pushed` (after its own push), `ready` (a hold) or `nothing` as the fixer, so crediting, Fix ready, Push and self-review's waits are unchanged.
- C2: the record carries the head the first line worked on; the station's push leases to that head, never to a head someone else pushed meanwhile. After a refused push it re-anchors to the current head when it tells the second pass to rebuild there.
- C2: the second pass does not call `to-workers` (the departure machinery moves only the fix session). Its brief says to file `question` for work past the PR; Brian's to-workers press moves the fixer with the shared clone, and drops the second-pass record.
- C2: "Second pass" is Working only while its session runs; owed and not yet started it is "Second pass next" (queued), so every Working row still needs a live turn.
- C2: Brian's Push on an ADR now has the station push the held commit (after `approveAdrPush`), instead of telling the fixer `Push it.`: the fixer wears `commits-only`. The fixture's station push now moves GitHub's head, as the real push does.
- C2: `ALL_LANES` (in `second-pass.ts`) is every lane, for explain and the unsplit suites; `lanes.ts`' own list leaves the second pass out to avoid an import cycle.

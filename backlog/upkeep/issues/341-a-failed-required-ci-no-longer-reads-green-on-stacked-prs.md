# UPK-341 — Hand-dispatched CI counts on stacked PRs: a failed required-ci no longer reads as green in the view or on the board

ID: UPK-341
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-466 (report 189). On 3 Nov `actions.prs.view` said #4060 was "passing" at head b091d1b0c though `required-ci` had failed in ci-trigger run 41664347018. The PRs lead reported it green, the Workers lead repeated it, and Brian saved a preview Safety decision on that basis; the /preview bot then refused with "Not deploying — CI is red".

GitHub's commit rollup leaves out `workflow_dispatch` runs, and that is how CI runs on a non-main base: for that head the rollup answered SUCCESS with 12 contexts, and REST check-runs answered 48, with the failures among them. The view, the monitor's checks and the station's facts all read only the rollup, and nothing knew `required-ci` should be there.

## What

- `stations/prs/head-checks.ts` is the one owner: given a head and a base it answers the head's REST check runs when the base is not main, and makes no call when it is. `withDispatched` folds them into the rollup's contexts, latest per name, and `ciGapOf` says what is missing. `reads.ts`, `checks.ts` and `facts.ts` read through it, so the view, checks and row cannot disagree.
- `REQUIRED_CHECK = "required-ci"` is named once.
- `required-ci` failed or pending on the head means CI is failing or pending everywhere, even when the rollup says SUCCESS. A failed dispatched job is listed with its run link, and `checkLogs` reads it.
- Absent on a stacked PR: view, find, row, desk and lead overview say "required-ci: not run at this head", never passing. It does not count as failing, and `isCiGreen` is unchanged by absence. A `ci-green-at-head` watch waits, since it tells an agent CI is green.
- A failed REST read says "checks unknown": not green, not failing, and not "CI running past its budget".

## Comments

Keeper's choice, for Brian: absence reads as today for the lanes, because stacked PRs wait for a hand dispatch and must not stall self-review forever. So self-review, reviewer requests by rule and similar lanes still start on a stacked PR whose `required-ci` has not run; only what is said to people and agents changes.

One departure from the spec: it asked to refetch only while a run is unfinished or `required-ci` is absent. A finished failure is re-read too, on the two-minute pacing, because otherwise a re-dispatch at the same head would never be seen and the PR would read failing until its next push. A head whose `required-ci` passed is never read again, so a later failing dispatch at that same head goes unseen until the head moves or the station reloads.

A managed repository with no `required-ci` at all reads "not run at this head" on its stacked PRs.

Landed in the commit carrying this ticket (R-466 · UPK-341).

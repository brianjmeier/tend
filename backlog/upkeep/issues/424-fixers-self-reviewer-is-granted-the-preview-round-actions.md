# UPK-424 — A Fixers self-reviewer is granted the preview round actions its brief names

ID: UPK-424
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-568. The Fixers self-review brief (`SELF_REVIEW_PREVIEW`, R-497) tells the reviewer to run a preview round with `actions.fixers.startPreview`, `previewAsk` and `finishPreview`. On the devbox, ivory-petrel (pi, station fixers) reviewing #4437 had none of them among its 98 Tend actions, so it could not run the round. The cause was the grants: a Worker briefed by Fixers gets its task actions from `TASK_ACTIONS.fixers` in `examples/stations/brian/lib/worker-capabilities.ts`, which listed `fix, report, progress, babysit, to-workers, explain` and none of the preview actions. The devbox's station copy and the pi tool refresh were not the problem: the grant was missing at tend main.

## What

- `TASK_ACTIONS.fixers` also grants `startPreview`, `previewAsk` and `finishPreview`. The station still decides who may run a round (lease holder, self-reviewer, Lead or Brian).

Tests (`examples/stations/brian/lib/pr-station/self-review-grants.test.ts`):

- A Fixers Worker briefed to self-review is granted `startPreview`, `previewAsk` and `finishPreview`.
- Guard: every `actions.fixers.<name>` named in the self-review brief (`selfReviewBrief` and `SELF_REVIEW_PREVIEW`) is in that Worker's grants.

## Comments

- Fix: see the commit whose trailer names R-568 · UPK-424.

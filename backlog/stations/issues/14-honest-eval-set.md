# ST-14 — An honest eval set: labels from the ledger and from Brian's presses

ID: ST-14
Status: ready-for-agent
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: new, from the adversarial review
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

The PoC's 95% plate agreement measures "agrees with the rules on 42
observations": `EVAL.md` says the expectations were written from the rules'
reading; 7 of 9 fixtures are one row; expectations accept two plates and up to
four verbs; no fixture covers what `SITUATIONS` actually handles (muted,
dequeued, stacked, re-review at a moved head, another agent's claim, a refused
report). Any improver (ST-13) or judgment (ST-12 §3) measured against that set
is measured against nothing.

## Outcome

A labelled set whose labels come from people and from what actually
happened, held out from anything that tunes against it.

## Acceptance criteria

- [ ] Labels from the lanes ledger: every `land`/`hold` line with its `why`
  (`lib/lanes/store.ts` `recordLanding`) becomes a row with the facts the
  worker had, exported by a script that reads the ledger and the prs memory.
- [ ] Labels from Brian's presses: each `Wrong words` (ST-13), each Fix,
  Review, Post, Push, Stop pressed on a row, with the row and facts at the
  moment of the press; a press is a label that the row's reading was acted on.
- [ ] At least 30 held-out live rows, never used for prompt iteration; the
  split is recorded and the held-out ids are not in any fixture file.
- [ ] One adversarial fixture per `SITUATIONS` row (26): the facts that make
  exactly that situation hold, plus the near-miss that makes the row above it
  hold instead.
- [ ] The scorer reports per field (word, second, cited fact exists) and per
  situation; there is no aggregate that hides a situation scoring zero.
- [ ] Runs under `bun test` offline; the live rows are a fixture file, not a
  network call.

## Comments

2026-09-18 — Filed from `opinions/adversarial-review.md` finding 2 into the
Stations project.
- 2026-09-19 — Under [ST-18](18-rules-proposed-not-written.md) this set has a second use: the ledger's landings and Brian's presses are the fixture source for a proposed rule, not only an eval for a runtime model. Whatever ST-17 decides about ST-13 step 2, the labelled set is kept.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent (parked behind ST-17, unchanged)**.
Ranked **#92 (P3)** in the 2026-09-22 prioritization.
Assignment: M · Sonnet 5 · medium effort — Well-specified data/fixture-building task against existing ledger code (lib/lanes/store.ts), bounded scope.

Still waits on: ST-17.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

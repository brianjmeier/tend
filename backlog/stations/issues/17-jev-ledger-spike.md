# ST-17 — Jev spike: replay the prs ledger's landings through the six hold criteria

ID: ST-17
Status: ready-for-agent
Type: research
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: new; Jev access arrived 2026-09-18
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Three tickets (ST-13, ST-14, ST-16) exist to make a model useful inside a
station, and each adds something: a decider port, an eval harness, an
inference endpoint. Under [ST-12](12-determinism-line-adr.md) a model may only
answer judgments over unstructured input inside a worker, with a reason,
behind a rail. The one such judgment the prs context makes is the landing
judgment (`examples/contexts/brian/lib/landing-judgment.ts`): six hold
criteria, each a yes/no question. Whether a typed-decision model answers those
six well on Brian's own PRs is the fact that decides whether any of the three
tickets deserves to exist. Nobody has measured it.

## Outcome

One script, information only, no code lands in Tend: every remembered landing
in the prs ledger (the lanes store writes `land` and `why` per PR) is replayed
through Jev as six `noul` questions over the state the worker had, and the
answers are compared with the worker's verdict and, where Brian pressed, with
his press. The result is a table on this ticket.

## Acceptance criteria

- [ ] The script lives under `poc/` and reads `TYPESAFE_API_KEY` from the environment; it sends only PRs from `brianjmeier/tend`, never a Theo repository, and no memory text.
- [ ] For each remembered landing: the six noul values, Jev's implied land/hold read as a band — below 0.3 hold, above 0.7 land, between the two undecided —, the worker's `land`, Brian's press if any, and latency.
- [ ] The table on this ticket states: agreement with the worker on holds, agreement on lands, how often confidence separated the two, cost of the run.
- [ ] A second question for [ST-18](18-rules-proposed-not-written.md): are Jev's answers steady enough across runs on the same PR to be read as typed facts by a deterministic rule (run-to-run agreement per criterion)?
- [ ] A one-paragraph verdict: which of ST-13 step 2, ST-14 and ST-16 stays, and which closes. If agreement on holds is below the worker's own consistency, all three close and this ticket records why.

## Comments

- 2026-09-18 — Filed the day Jev access arrived, as the simplification lens
  asked: one spike that can close three tickets is cheaper than three
  tickets that each add a mechanism.
- 2026-09-20 — Brian's rulings. The hold `why` and the PR body may leave the
  machine only under ZDR; until TypeSafe enables it, the spike and the
  dynamic station view carry a heading saying ZDR is not on, and Brian
  chooses which repositories to run them over at his own risk. The number is
  read as a band, 0.3–0.7, not a 0.6 line: an answer in the band is
  "undecided", three-valued on purpose. The key comes through
  [CFG-05](../../configuration/issues/05-provider-credentials.md), never a
  lib client reading the environment.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **in-progress — scaffolding exists, spike not yet run and reported**.
Ranked **#34 (P1)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Data-sensitive research spike (PR bodies/ledger reasons leaving the machine) with a results-and-verdict deliverable that gates three other tickets — real judgment required.

Definition gaps:

- poc/dynamic-station already has jev-client.ts, jev-decider.ts and jev-decider.test.ts, so scaffolding predates/exists for this ticket, but the ticket's required results table (agreement %, run-to-run steadiness, cost, verdict paragraph) is not present on the ticket file — the spike hasn't actually been run and reported.
- 2026-09-20 comments add ZDR/data-handling constraints (hold `why` and PR body may leave the machine only under ZDR) not yet folded into the acceptance criteria as testable gates.

Proposed acceptance criteria:

- [ ] Add an explicit gate: the spike script and prompts refuse to run against any repo other than brianjmeier/tend, and refuse unless TypeSafe ZDR is confirmed on, per the 2026-09-20 ruling.

Needs Brian:

- Which repositories Brian chooses to run the spike over, at his own risk, per the ZDR ruling.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

# ST-18 — Rules proposed, not written: the Retrospective opens a PR with a situation, its rule and its fixture

ID: ST-18
Status: ready-for-agent
Type: task
Created: 2026-09-19
Blocked by: [ST-12](12-determinism-line-adr.md)
Spec: [Stations](../spec.md)
Was: new; Brian's idea of 2026-09-19 — a model finds the rule, code generation locks it, the runtime only ever runs committed code
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

A station's decisions are rules, and the rules are written by hand: the prs
situations table (`examples/contexts/brian/contexts/prs/view.ts`, `SITUATIONS`)
is 26 rows over named predicates in `rules.ts`, each with a reason. Tuning them
today means reading the ledger and editing code. The Retrospective already
does the first half: its report type carries an `Edit` — the criterion by
name, the line as it stands, the proposed line, the cases that argue it — and
its brief says "propose one edit … cite the cases … never edit the criteria
yourself, a person posts them" (`contexts/retrospective/brief.ts`,
`memory.ts`). But an edit can only target a prompt line in the landing
judgment, never a rule.

The other shapes of the same idea were considered and refused: rules written
from a session (that is CB-01/CB-02, for new contexts, not tuning) and
runtime promotion of a model's answer into a rule (a second place rules live,
drift, a model in the tick — [ST-12](12-determinism-line-adr.md) forbids it).

## Outcome

The Retrospective's edit may target a rule. When the ledger says the same
reason landed or held the same kind of thing more than twice and the outcome
disagreed, the worker opens a pull request against the context's source that
adds or changes exactly three things: one `rule(name, reason, holds)`
predicate, one row in the situations table, and one fixture built from the
ledger cases that argued it. Brian's merge is the lock. Nothing runs a model
in the tick.

## Acceptance criteria

- [ ] A Retrospective edit has a second shape, `{ kind: "rule", situation, rule, fixture, cases }`; the report contract and its tests carry it.
- [ ] The worker opens the PR through the ordinary path (a clone, a branch, `gh pr create`), touching only `rules.ts`, the situations table and one fixture file; a PR that touches anything else is refused by the context's own check.
- [ ] The fixture is the cited cases, in the shape `page.test.ts` already uses; the PR must pass every earlier fixture, so a row that shadows an older one fails and the PR says which.
- [ ] Deletions are proposed as readily as additions: a rule no case has exercised in the window is an edit to remove it.
- [ ] A situations table past a stated size is itself a finding in the report.
- [ ] The one judgment that cannot compile to a predicate — "the change touches ground the ticket did not name" — stays a worker's judgment behind a rail; the ticket records that a Jev-extracted typed fact read by a rule is the only runtime model use allowed here, pending [ST-17](17-jev-ledger-spike.md).

## Comments

- 2026-09-19 — Filed from Brian's question "what if we use an LLM or Jev at
  first and then code generation to lock the option and make it
  deterministic?" Of the three shapes, this is the one on the simplification
  path: it adds no runtime mechanism, and the output is the code that is
  written by hand today. ST-14's ledger and presses become the fixture source
  for these PRs rather than an eval harness for a runtime model.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent (blocked, unchanged)**.
Ranked **#93 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Cross-cutting: report contract change, an agent-opened PR flow with a self-check, and a judgment/rail boundary.

Definition gaps:

- Depends on ST-12's ADR (unsigned) and ST-14's labeled set (unbuilt) as its fixture source.
- Confirmed the Retrospective's report/edit type currently has no `kind` discriminator (grepped report.ts) — still one shape, so the ticket's premise holds.

Still waits on: ST-12, ST-14.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

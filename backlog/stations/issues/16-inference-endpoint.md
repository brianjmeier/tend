# ST-16 — A first-party inference endpoint for the daemon

ID: ST-16
Status: needs-info
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: new, from the PoC's terms and the adversarial review
Difficulty: L
Model: Brian (human)
Effort: high

## Problem

No inference API exists in the daemon today (`grep fetch( packages/tend/src`
finds none). The PoC called OpenCode Go, a coding-agent subscription whose
terms the PoC's own README limits to experiments; a 30 s background loop is
not experiments. The adversarial review's finding 4: the prompts carried
titles, branches, labels, 600 chars of body, worker `why`s and the landing
judgment, to a repository named by a constant with no allowlist. For Theo's
repos that is a data-sensitivity question before it is a product one.

## Outcome

The daemon holds one inference key and one endpoint, calls it only for repos
on an allowlist, redacts what leaves, and ST-13 is the first caller.

## Acceptance criteria

- [ ] Endpoint and key in daemon-held secrets, never in a context's source; a
  context calls `tend.infer(...)` (or the chosen name) and never `fetch`.
- [ ] A repo allowlist in settings; a call for a repo not on it is refused
  with the reason. Default: `brianjmeier/tend` only.
- [ ] Redaction before the wire: no PR body, no memory fields, no ledger
  `why`; titles and check names only, unless Brian widens it per repo.
- [ ] Every call logged with repo, token counts and latency to
  `$XDG_STATE_HOME/tend/infer/*.jsonl`.
- [ ] Needs Brian: self-hosted, or a provider approved for Theo repos; which
  model; the budget.

## Comments

2026-09-18 — Filed from the PoC's "Acceptable use" and
`opinions/adversarial-review.md` findings 4 and 5 into the Stations project.

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-info**.
Ranked **#94 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Brian (human) · high effort — Blocked on Brian's provider/budget decision; an agent can prepare the allowlist/redaction/logging scaffolding in parallel once the provider is named.

Definition gaps:

- Needs Brian's decision on self-hosted vs. approved provider, model choice, and budget before any implementation criterion is testable.
- Confirmed no inference/fetch API exists in the daemon today (grep for `fetch(` in packages/tend/src found none) — the ticket's stated problem still holds.

Needs Brian:

- Self-hosted inference vs. an approved provider for Theo's repos.
- Which model.
- The budget.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, more rulings).

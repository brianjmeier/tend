# ST-16 — A first-party inference endpoint for the daemon

ID: ST-16
Status: needs-info
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: new, from the PoC's terms and the adversarial review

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

# UPK-244 — Brian's setup: the devbox ladders keep their Pi-key probes when the setup is re-applied

ID: UPK-244
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-351 (report 207). On the devbox the workers, us-only and prs ladders probe their LiteLLM keys so a key whose budget is back returns before its 00:00 UTC reset (R-350). Those probes were added live with agents.configure; `agent-policy.json` had none on those ladders, and agents.configure replaces a ladder whole by name, so re-applying the setup would erase them.

The same file's `default` ladder names Pantry, Retrospective, Safety and Shells. Live it also serves transient `wf-*` workflow stations.

## What

- The devbox `workers` and `us-only` ladders probe `tend-base` and `tend-backup`, and `prs` probes `tend-prs`: Opus on litellm, effort off, every 10 minutes, as live. The Mac names no `tend-*` rung and is unchanged. The ai-sharing copy matches, save its machine name.
- Workflow stations: a ladder names stations only by id (`stationLadderNamed`, `apps/daemon/src/conversations/agent-policy.ts`), with no wildcard or "unnamed stations" rule, and `laddersEdited` replaces a ladder whole, so a re-apply drops the live `wf-*` ids from `default`. Those stations then have no ladder and start on the machine default. Both READMEs say so; no daemon feature is added here, and the keeper files it separately.

Tests: `examples/stations/brian/agent-policy.test.ts` asserts every ladder probes each Pi key rung it walks, beside the existing fence and served-twice checks.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

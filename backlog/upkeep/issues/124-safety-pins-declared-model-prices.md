# UPK-124 — Safety's own model passes its price rule even when the catalog has no price for it

ID: UPK-124
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-193 (report 91). Brian's rule (23 Oct): Safety runs only models priced at most $0.50 per 1M input tokens; an unpriced model is refused. Safety's stored and declared model is `litellm/fireworks/global/deepseek-v4-1-flash`. When its catalog row carried no cost, the gate refused it and the daemon logged `"safety" launches its declared default instead of its stored choice`, so Safety's own default was not known to pass its own rule.

Cause: the gate (`modelAllowedFor` in `apps/daemon/src/conversations/model-limits.ts`) read a price only from the catalog row's `cost.input`, and litellm rows do not always carry one.

## What

- The SDK's `models` section takes `prices`: `{ [model value]: { input, output } }` USD per 1M tokens, for declared defaults only (admission refuses a price for an undeclared model). `STATION_MODELS_KEYS` lists it.
- The gate uses the catalog price when present, else the pinned one; a model with neither is still refused.
- `resolveStationLaunch` no longer reports a replacement when the launched default is the same model as the stored choice.
- Safety pins Luna ($0.20 / $1.20) and DeepSeek v4.1 flash ($0.22 / $0.66) from the litellm rows in `~/.pi/agent/models.json`, and declares them only on a Tend whose `STATION_MODELS_KEYS` includes `prices`.

Size: install. The gate is daemon code, so the spec's `reload` could not hold; the station change feature-detects and loads unchanged on today's Tend.

## Comments

- Landed in the commit that adds this ticket.

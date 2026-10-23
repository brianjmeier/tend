# UPK-48 — A Pi conversation launches on any model the picker offered, because both wait for the providers' own listings

ID: UPK-48
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-103 (report 29): on the devbox the picker offered
`litellm/openai/us/gpt-6-luna`, Safety was set to it, and every new reviewer
failed with "The conversation refused its configuration: Model not found:
litellm/openai/us/gpt-6-luna." The model lived only in the provider's remote
listing (cached in `~/.pi/agent/models-store.json`), not in `models.json`.

Cause, confirmed against real Pi in RPC mode: Pi builds its model snapshot
from static config, then fills in provider listings without awaiting it. An
extension's `registerProvider` triggers `void refresh()` (core/model-runtime.js),
and RPC mode starts its network refresh in the background (main.js, "RPC
refreshes catalogs here in the background"). A `set_model` sent at launch
reaches the snapshot first and is refused, even when the store already holds
the model. The probe and a live `sessions.configure` read the same snapshot
later, after the refresh had landed. Launch and probe use the same agent dir
and store; only the timing differed.

## What

Brian's direction: each provider has one model list, the remote one, and the
store is only its cache.

- Tend's Pi extension awaits `ctx.modelRegistry.refresh({ force: true })` in
  `session_start`. Pi awaits extension `session_start` before it reads RPC
  input, so the probe and every launch apply models only after the
  providers' listings are fetched again. Each successful fetch rewrites the
  cache, so new models appear and removed ones disappear. The refresh is cut
  off after 10 s, inside discovery's 15 s deadline. A Pi without
  `modelRegistry` starts as before.
- When a provider's fetch fails, Pi uses its cache. The extension reports the
  failure and the cache's `checkedAt` on the `tend:model-listing` status. The
  probe carries it as `listingFailure`. The shelf then shows the catalog at
  the cache's age, marked stale (the picker's "Catalog updated 12:25 UTC ·
  may be stale"), and logs the error. Launched conversations keep that status
  off their chips.
- A launch whose model the provider no longer lists is refused with "<provider>
  no longer serves <model>; pick another".
- Prices stay on the same listing rows Pi returns, for R-102 to read. Tend
  names no specific model.

## Comments

- Pi's RPC has no command that refreshes models or waits for a refresh.
  Awaiting it inside Tend's own extension, before stdin is attached, is the
  RPC-supported path, and it needs no sleep.
- Verified with real Pi 1.0 and a fixture provider extension. Without the fix,
  `set_model` on a remote-only model was refused at launch, even with it in
  the store. With Tend's extension it succeeds. After the model is removed
  upstream it is refused, and the store is rewritten without it. A failed
  fetch reports the cache's age. The repo has no real-Pi test harness, so this
  stays a manual check.
- With the remote listing authoritative, the static litellm entries in Brian's
  ai-sharing `models.json` are redundant. The litellm extension only needs
  its `baseUrl` and `api`.
- Landed with the commit "fix(pi): launch and probe wait for the providers'
  model listings" (size: install).

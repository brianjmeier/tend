# UPK-277 — Safety reads the provider's real refusal from a failed reviewer, so the budget outage is named and held

ID: UPK-277
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-390 (report 228). R-388 (UPK-272) shipped in alpha.200, but on the devbox, while litellm key brian-prs-automation-key was over budget, every Safety verdict still said "The Safety reviewer could not run: its last turn ended in an error." with no provider text. Safety never held new reviewer starts and never raised the outage alert. The R-388 tests used a hand-built transcript whose last part was the error note.

The captured shape shows the real cause. A pi rpc turn that the provider refuses for budget writes the provider's words as a `note: "error"` part on the agent item. The pi transport also emits a `limit` event, and the conversation host's `moveOnLimit` then appends its own system note after the error ("…'s budget limit is reached; no fallback agent is left to switch to.", or the held note). That note goes through `withItems` and leaves `hasTurnFailed` set, so the glance stays `failed` with `turnEnd: {kind: "ended"}` and carries no text. `errorTextOf` (`examples/stations/brian/stations/safety/reviewer.ts`) only accepted the transcript's last part, which is now Tend's note. It returned null, so `providerRefusalOf` was never called. The glance has no error field to prefer, so the transcript is the only place the words live. `reconcile` already reads it before `retire` deletes the reviewer.

## What

- `tests/acceptance/agents/fake-pi.ts` gains an `over budget` cue. It fails the turn with the devbox's 429 budget_exceeded text, with the key masked as the provider masked it.
- A daemon test in `conversation-host-usage-limit.test.ts` runs that cue through the real pi transport and conversation host. It pins the glance and the last two transcript rows as `examples/stations/brian/stations/safety/fixtures/pi-budget-refusal.json`, so the station tests use the captured shape and the fixture cannot drift from the daemon.
- `errorTextOf` walks back from the end through the last turn, stopping at the user's prompt, and takes the newest non-empty error note. Tend's trailing notes no longer hide it, and an error from an earlier turn is never this turn's reason.
- When no text is found, the reason says where Safety looked: "its last turn ended in an error, and neither its turn end nor its transcript said why."
- `providerRefusalOf` also reads LiteLLM's `Key=<alias>` before the masked `sk-…` beside it, so the reason names brian-prs-automation-key. Everything else about it is unchanged.

Tests: `reviewer.test.ts` ("a model provider that refuses the reviewers' key", now on the captured shape: the reason names the budget and the key, N queued calls give one alert and no starts apart from the probe, a reviewer deleted right after failing still names the refusal, an earlier turn's error is not the reason, and no text gives the "neither … said why" line), `tend.station.test.ts`, `lib/provider-refusal.test.ts`, and `conversation-host-usage-limit.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

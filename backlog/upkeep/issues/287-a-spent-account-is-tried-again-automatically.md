# UPK-287 — A spent account is tried again automatically, not only when a ladder names a probe or Brian presses Try it now

ID: UPK-287
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-404 (report 236). A spent account in Settings showed "Limit reached · …" and a Try it now press. Tend tried it again on its own only when a station ladder listed it under `rules.probes` with `everyMinutes`: `waiting()` in `apps/daemon/src/conversations/agent-probes.ts` returned `options.probes().filter(spent)`. Any other account stayed spent until its recorded reset passed or Brian pressed Try it now, even when the provider freed it early or never said when it resets, so conversations held on it waited for nothing. Try it now itself refused an account no ladder named ("No ladder names a probe or a model … so Tend cannot try it now"), because `probeChoiceOf` in `agent-settings.ts` found a model only in a ladder probe or rung. Brian: "I want the 'Try it now' to be more automatic."

## What

- The probe loop (`agent-probes.ts`) schedules every spent account from `accounts.exhaustedAt`. An account with a signed-out mark is skipped: it waits for sign-in. Each account is tried at the earlier of its reset time and one cadence from now, then every cadence while it stays spent. The cadence is `DEFAULT_PROBE_MINUTES` (15) unless a ladder probe's `everyMinutes` names one for that account. A mark that lapses at its reset still gets its try at that moment, so an answer clears it and wakes the held conversations then.
- `createProbeChoices` (`agent-probes.ts`) is the one resolver for a try's model: the ladder probe, else a ladder rung naming a model on that account, else the program's catalog default, else its cheapest listed model (`catalogModels` in `agent-settings.ts`). The loop, through the conversation host, and Try it now both use it, so both always have a model when the program lists one. `ConversationPolicy.catalogModelOf` carries the catalog read in from the daemon sidecar.
- A successful try clears the mark and calls `onCleared` as before. A refused try or a missing model reschedules.
- `AgentProbes.nextTryOf` exposes the next scheduled try. Settings' account listing adds it to spent rows as `nextTry` (`AgentAccountRow`, decoded on the wire). The Settings row (in UPK-286's "kind · frees at … · reason" shape) reads "budget · frees at 21:00 · tries again at 14:35", or "usage limit · tries again at 14:35" in place of "checking until it answers" when the reset is unknown. Try it now stays as the manual override.

Tests: `agent-probes.test.ts`, whose ledger fake now drops lapsed marks as the real one does (an account no ladder names is tried at its reset with the catalog's model; with no known reset it is tried every default cadence while refused; a dated account is tried every cadence and once more at its reset, then the loop ends; an answered try clears the mark and wakes the waiting once; a signed-out account is never tried; a ladder's `everyMinutes` sets the cadence), `agent-settings.test.ts` (Try it now on an unnamed account probes with the catalog default, or the cheapest model; a spent row carries `nextTry`), `AccountSettings.test.tsx` (a spent row shows when Tend tries it again), `agents-wire.test.ts` (the row keeps `nextTry`), `procedures.test.ts` (the refusal now names the empty catalog). `conversation-host-usage-limit.test.ts`'s ledger fake drops lapsed marks too.

## Comments

- Landed in the commit that carries `R-404 · UPK-287`.
- A reset time is when the ledger stops counting a mark at all, so the spec's "a try at its `until`" happens as the mark lapses. A refused try then does not re-mark the account: a refused probe also covers timeouts and empty answers, and re-marking those could lock a free account.
- The cheapest model is chosen by the catalog row's `cost` (input + output). A row with no cost sorts last.
- No station code changed.

# UPK-401 — Delegate refuses a model's full id, a Worker an agent starts is that agent's child, and a Worker still running background tasks is not quiet

ID: UPK-401
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-535 (report 244). The Lead delegated background claude-code Workers with model "claude-sonnet-5-5", the full id behind the offered name "sonnet". Delegate accepted it, because `validateModel` in `lib/model-catalog.ts` matched an offered name or its `resolves` value, and launched with the full id. Each Worker came to rest about 30s later "without reporting", recorded with origin user and supervisor null, so the Lead was never told. `lead.ts` lists delegate in STARTS, and `station.ts` wrapped STARTS in `lead.asPerson`, which rewrote the Lead's caller as the person before delegate read `originOf(ctx.caller)`. Separately, `laneAtRest` in `lib/worker-projection.ts` counted an idle conversation as at rest even while the program's own subagents or background shells ran, since the daemon's `backgroundTasks` count never reached stations.

## What

- Model: delegate accepts only a name the program offers. A full id (or any other id) is refused before anything is recorded or launched, listing the offered names: `"claude-opus-5-5" is not a model claude-code offers; pass one of: opus, sonnet, haiku.` Brian chose refusal over translating the id.
- Upkeep's default uplifter pick becomes `claude-code · opus`, and a state file still holding the old default `claude-code · claude-opus-5-5` reads as `opus`, so Upkeep's builders keep starting under the stricter check.
- Supervisor: delegate is no longer rewritten as the person for the Lead. Every Worker an agent session starts records that session as origin, and a background one names it as supervisor. Only the person's own delegations have no supervisor. The existing rest mail then reaches that supervisor, wherever it stands.
- Daemon/SDK: the conversation summary carries `backgroundTasks` while the program has background tasks open (absent when none), through `packages/protocol` and the `tend` glance type. In stations, `laneAtRest` and `laneWorking` count an idle session with background tasks as working, so supervisor mail does not call it quiet. Against a daemon without the field, today's behaviour stands.

Tests: `lib/model-catalog.test.ts` (full id refused listing names, offered name accepted); `stations/workers/tend.station.test.ts` (delegate with a full id refuses and records nothing, "opus" is recorded as "opus"; the Lead's background Worker names the Lead as origin and supervisor and a quiet rest mails the Lead; a Worker's sub-Worker mails that Worker, not the Lead; the Lead's frontline Worker is its peer with no supervisor; Brian's own background delegation has no supervisor); `lib/supervisor-mail.test.ts` (idle with `backgroundTasks: 2` gets no quiet mail, then mails at 0; a summary without the field keeps today's mail); `stations/upkeep/memory.test.ts` (the default and the retired default read as opus); `apps/daemon/src/conversations/conversation-state.test.ts` (the summary carries the count as tasks start and end).

## Comments

- Landed in the commit whose trailer is `R-535 · UPK-401`. Size: install (daemon, protocol and SDK types); the station code feature-detects the field.

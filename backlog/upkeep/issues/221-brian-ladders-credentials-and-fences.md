# UPK-221 — Brian's ladders, credentials and fences: a spent LiteLLM key falls back to the backup key

ID: UPK-221
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-325, the last case of the fallback redesign (`.scratch/fallback-model/design.md` §3, §5 slice 6). On 2026-10-28 the devbox key hit its LiteLLM budget (429 `budget_exceeded`) and every devbox Worker stopped: the setup's `agent-policy.json` still had one `default` ladder serving every station, no key-tag credentials, and no station declared a fence. The PRs self-review delegated simplification to Claude Code (`prs/briefs.ts:23`), and Upkeep walked its own uplifter ladder (`upkeep/station.ts:172-189`).

## What

- `agent-policy.json`, devbox: ladders `workers` (Workers, Backlog: Claude Code `work` → `personal` → Pi `tend-base` → `tend-backup`, Opus 5.5 at medium, refusals to Kimi on `tend-base`), `us-only` (no station: `tend-base` → `tend-backup`) and `prs` (PRs: Pi `tend-prs` alone). Mac: `default` keeps Pi on its own ChatGPT plan and no longer serves PRs or Upkeep; a new `upkeep` ladder (Claude Code, then Pi on the ChatGPT plan) serves Upkeep inside its fence.
- `agent-credentials.json` (new): per machine, the credentials those rungs name. `AgentPolicyRecord` carries no credentials (the registry behind `accounts.add` / `accounts.schedule` does), so they live beside the policy rather than in it: devbox Claude Code homes `work`, `personal`; Pi key tags `tend-prs`, `tend-base`, `tend-backup`, each reset by its budget at 00:00 UTC.
- Fences: PRs `{ programs: ["pi"], credentials: { pi: ["tag"] } }`; Upkeep `{ programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } }`.
- PRs self-review's simplification sub-Worker runs on Pi (the PRs ladder's key) with the `simplify` skill.
- Upkeep: one "starts on" pick for the keeper, builders and fixers (`agents.uplifter`; older state's first `uplifters` pick is read as it). No station-side walk: a pick that cannot start is tried again on the next pass; a spent limit is the machine ladder's job.
- READMEs (setup, Workers, PRs, Upkeep) say which ladder serves each station and how a spent key falls back.

Tests: `examples/stations/brian/agent-policy.test.ts` (each machine's policy through the daemon's `decodeAgentPolicy`; credentials; no ladder crosses a fence it serves; a Workers conversation on a tend-base budget 429 moves to tend-backup and back at 00:00 UTC; a PRs conversation holds until then and its fence skips Claude Code), `prs/briefs.test.ts`, `upkeep/tend.station.test.ts`, `upkeep/tend.view.test.tsx`.

Size: reload.

## Apply it

After Brian has tagged the devbox keys (`litellm-key tag tend-prs`, `tend-base`, `tend-backup`), the keeper or Brian applies the setup's credentials and policy to each machine from the Mac, credentials first, with the two commands in the setup README's "Agent policy" section (`tend call accounts.add` / `accounts.schedule` per credential in `agent-credentials.json`, then `tend call agents.configure` per machine in `agent-policy.json`). Until then the running daemons keep their old single ladder.

Open: on the devbox, stations no ladder names (Safety, Retrospective, Pantry, Shells, Tunnels) have no fallback once the file is applied, as §3 writes it.

## Comments

- Landed in the commit that adds this ticket.

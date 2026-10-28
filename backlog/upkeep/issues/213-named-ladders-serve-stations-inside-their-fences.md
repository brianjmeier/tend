# UPK-213 — Named ladders serve stations, station fences bound every route, and a spawn resolves its agent where it lands

ID: UPK-213
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-305 (report 174), slice 4 of the fallback design (`.scratch/fallback-model/design.md`, §2 and §5 slice 4, B2). The machine had one fallback ladder for every station, so PRs could not walk a different ladder from Workers, and nothing kept a station's agents on the programs, credentials and providers it may use. A spawn that named pi without a credential started on Pi's own sign-in instead of the key tag its station's ladder uses, and a spawn that named no program started on `AgentPolicyRecord.default` even when the station's ladder starts elsewhere.

## What

- `AgentPolicyRecord.ladders: Record<name, { rungs, rules, onRefusal?, stations }>` replaces `fallback`. A station named by no ladder has no fallback; two ladders may not serve one station. Station code never names a ladder; `ctx.fallback` is the ladder serving the station, or null.
- `defineStation({ agents: { programs, credentials?: { [program]: ("home"|"tag"|"own")[] }, providers?: { deny } } })` declares a fence (`STATION_AGENTS_KEYS` for feature detection). `apps/daemon/src/conversations/agent-fence.ts` owns `allowed(fence, route)` and `ladderCrossing(fence, ladder)`; an unfenced station allows everything.
- The fence is checked when a ladder is written (`agents.configure` refuses a ladder crossing a station it serves, naming the station), at every walk (`isRungAllowed` = fence + the station's price gate), and at spawn. `ladderCrossing`/`allowed` are the hook the pin (slice 5) calls.
- Spawn resolution at the boundary: a spawn naming a program but no credential takes the credential of the station's ladder's first rung on that program (`own` with no ladder); a spawn naming no program starts on the ladder's first rung, not the default. The fence then checks the result; a crossing spawn is refused naming the station.
- An `onRefusal` that names no credential keeps the current one on the same program (`refusalRouteOf`), both when a refused turn moves and when the fence is checked; one on another program that names none is refused at write.
- A remote host still on the one-fallback build answers `fallback`; the listing reads it as `ladders.default` serving that host's stations, so Settings keeps working across a mixed install.
- `agents.configure`/`agents.policy` read and edit per ladder (`ladders`, `ladderPreviews`); Settings › Agents shows one block per ladder with a "Serves" row of station switches and an "Add ladder" press.
- State rung 32 → 33 moves the single `fallback` into `ladders.default`, serving every station. `examples/stations/brian/agent-policy.json` follows; no fences are declared there (PRs stays unfenced until slice 6).
- ADRs `2026-10-28-agent-routing-and-credentials.md` (Ladder, Fence, resolution at the boundary) and `2026-09-30-agent-policy.md` (Decision 4) amended.

Tests: a PRs spawn naming pi lands on tend-prs (`LITELLM_KEY_TAG=tend-prs`, through the real session and conversation hosts); a spawn naming no program lands on the ladder's first rung; a crossing ladder is refused at write; a crossing spawn is refused naming the station; a walk skips rungs the fence forbids; an onRefusal on another program without a credential is refused; the migration turns a single fallback into `ladders.default` on every station with identical walks before and after; the SDK admits and refuses fences.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

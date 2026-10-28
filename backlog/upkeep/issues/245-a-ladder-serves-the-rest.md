# UPK-245 — A ladder can serve "every station no other ladder names", so workflow stations keep a fallback when the setup is re-applied

ID: UPK-245
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-352 (report 208). A ladder named its stations only by id (`AgentLadder.stations: string[]`), so Brian's committed setup could not give the devbox's transient `wf-…` workflow stations a ladder. Re-applying the setup replaced `default` with its four named stations, and every running workflow station was left with no fallback: a usage limit stopped it instead of moving it. The id lists also tripped `servedTwice` on Brian's first apply. Nothing appended new ids at runtime. The `wf-…` ids on the live default were seeded by the 32 → 33 migration, which listed every station present then. Settings' first "Add fallback" seeded every held station the same way.

## What

- SDK: `AgentLadder.stations` is `readonly string[] | "rest"` (`REST_OF_STATIONS`, `namedStationsOf` in `packages/tend/src/handoff.ts`). The decoder accepts `"rest"` and refuses two rest ladders in one policy.
- `stationLadderNamed(policy, stationId, fence)`: the ladder naming the station wins. Otherwise the one rest ladder serves the station, by its own name, when the station's fence admits its rungs. A fenced station the rest ladder crosses (PRs on the Mac, Upkeep on the devbox) keeps no fallback, as before, and is not refused. Every caller now passes the station's fence.
- `agents.configure` refuses two rest ladders, naming both. An id named twice is still refused. A named id beside the rest ladder is fine.
- Rung 33 → 34: a `default` ladder that lists stations serves the rest. Ids it shared with other ladders drop out by construction.
- Settings › Agents: each ladder's Serves row has an "Every other station" switch. It is on for the rest ladder, which hides the per-station switches, and inert on the others while one ladder holds the rest. The first fallback starts serving the rest.
- Brian's setup: `default` serves the rest on both machines. The README states the rule in place of R-351's warning. ADRs 2026-09-30 agent policy and 2026-10-28 routing are amended.

## Comments

- Landed in the commit carrying this ticket (trailer `R-352 · UPK-245`).

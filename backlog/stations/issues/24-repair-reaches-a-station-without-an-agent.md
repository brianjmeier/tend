# ST-24 — Fix with an agent reaches a running station that declares no agent program

ID: ST-24
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-stations`, which adds `repairStation`)
Spec: [Stations](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [ST-19](19-fix-with-an-agent.md), found by the 2026-09-23 stations gap pass (not an acceptance criterion of ST-19)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Once a station has evaluated, `stations.repair` spawns the repair conversation into the station's
own id (ST-19 AC3: a settings refusal after Reload). `agentProgram(contextId)` then answers the
activation's `machine.agent`. If the station declares no agent (for example
`machine: local({ terminal })`), the session host refuses: "The context "x" declares no agent
program — a conversation needs one". The press therefore fails on exactly the stations whose
authors did not think about agents, which contradicts ST-19's "an agent can always help". Every
shipped station declares `pi()`, so today this only hits stations people write themselves.

## Outcome

Fix with an agent works on every failing station, whether or not the station declares an agent
program. An ordinary conversation spawned into such a station still refuses, as it does today.

## Acceptance criteria

- [ ] Brian rules on the fallback (why this is `needs-triage`). The options: the repair, and only
  the repair, uses the daemon's repair program when the running station declares none; the repair
  lands under a separate daemon-owned record; or the press is hidden and says why.
- [ ] A `context-hosting.test.ts` test: a running station with no `agent:`, whose settings refused
  after a change, spawns a repair session through `repairStation`. It asserts the program used and
  the cwd.
- [ ] A plain conversation spawn into that station still refuses with today's sentence.
- [ ] No station code runs to make it work, and `stations.repair` still refuses an agent caller.

## Comments

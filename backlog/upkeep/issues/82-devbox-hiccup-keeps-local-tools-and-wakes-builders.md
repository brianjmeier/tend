# UPK-82 — A devbox hiccup no longer costs local sessions their tools, and a builder that stops mid-build is woken

ID: UPK-82
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-145 (Upkeep keeper, report 60). Builders R-141 and R-144 stopped mid-work with their fixes uncommitted and stayed "exited" until the keeper looked in their workspaces and mailed them. The install switch (02:17Z) was not the trigger. The devbox transport flapping was. At 01:58:32Z the dev-brian transport missed a round trip, and at 01:58:47Z every local session's `tools` call was refused with "The connection was closed". The same happened again at 02:11:21Z.

"The connection was closed." is the reason Bun gives a server request's signal when the client hangs up. A local agent's tool catalogue waited on the devbox's catalogue read. On a dead transport that read waits for its 5s deadline and then for a round-trip probe of up to 15s more, which outlasts the agent bridge's 20s patience. The bridge hung up, the router rethrew the cancellation as a refusal, and the agents lost their tools. Upkeep's only safety net acted after a builder had rested two hours. An exited builder whose case was still building was neither woken nor shown.

## What

- `createRemoteProcedureRouter` (`apps/daemon/src/machines/remote-routing.ts`): agent action discovery reads each remote machine's catalogue under its own `REMOTE_DISCOVERY_DEADLINE_MS` (3s), on injected timers (`agentDiscovery: { project, timers }`). A machine that has not answered by then is cancelled and omitted with the existing "could not read a machine's catalogue" log, so local tools always answer. A caller that leaves still cancels as before.
- Upkeep: a building case's builder whose conversation is exited, or whose session is not alive, is mailed "Upkeep woke you: you stopped mid-build. Your checkout has your work; carry on." once per stop. The case's new `stopped` flag (decoded as false from older state) holds while it is stopped, the page reads "builder stopped mid-build · Upkeep woke it", and the flag clears when the builder is back. A landed or held case is not building, so its builder is left resting. The two-hour hand-back to the keeper still applies when the wake does not take.
- The drain at the install switch already continues the turns it interrupted (`interruptedTurn` → "Continue the interrupted work."), which is why R-142 came back. R-141 and R-144 had already ended their turns before the drain, and the station's wake covers that case. Station code calls no new daemon procedure or field: `conversation.status` and `alive` are read today.

## Comments

- Red: the daemon test "a remote catalogue read that hangs is omitted at the discovery deadline…" times out without the deadline. The Upkeep test "a builder whose conversation exits mid-build is woken once per stop…" fails without the wake (expected 1 mail, received 0).
- Green: `remote-routing.test.ts`, `procedures.test.ts`, and Upkeep's `tend.station.test.ts`, `tend.view.test.tsx` and `brief.test.ts` (277 pass). Also `check-types`, `check-deps`, and the station-source gates. At load average 60–74, four gate tests and three Upkeep `landing.test.ts` tests overran their limits on a clean base too. Each passes alone or with a longer timeout.
- Manual check (cut the devbox transport and call a tend tool from a local builder) is for Brian after the install.
- Landed in the commit that adds this ticket.

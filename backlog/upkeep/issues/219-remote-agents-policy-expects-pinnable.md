# UPK-219 — The remote agents.policy test expects each station's `pinnable`

ID: UPK-219
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-326 (report 194). alpha.185 (main at R-317, the pin) failed the install gate, so it was not published. `apps/daemon/src/machines/remote-routing.test.ts` "agents.policy gathers every host's policy and names the machine it cannot reach" still expected the remote workers station without the `pinnable` that R-317 added to every station entry.

## What

A remote host computes `pinnable` itself, from its own ladders and each station's fence (`apps/daemon/src/conversations/agent-settings.ts`). `stationOf` in `packages/protocol/src/agents-wire.ts` carries that list across and reads a missing one (an older remote) as `[]`. The gathering was already correct, so no code changed. The test now expects `pinnable: []` from a remote that leaves it out, and adds a remote station whose `pinnable: ["night"]` arrives unchanged. Local and remote entries have the same shape. The full shard gate (`bun run tooling/test-shards.ts`) passes.

## Comments

- Landed in the commit carrying R-326 · UPK-219.

# UPK-533 — Occupied ports and a short stack do not block new leases

ID: UPK-533
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

Several consecutive blocks were occupied by orphan stacks. An API lease also got only a database URL.

## How it is proved

Verify the occupied-block scan, orphan grace and a short stack before an auth start. Check the status field variants and keep live leases out of the sweep.

## Reports

Devbox, 13 filings. Last revision and report key prefix for each group

- 71 `372552210e92`
- 72 `d0b78084d3ff`
- 79 `bc4178fb259a`
- 81 `2f88a1c57d1b`
- 82 `17f5ade89ffa`
- 83 `4c04f67c5eb2`
- 88 `ce11719ae6c7`
- 90 `f8f66ae5f643`
- 91 `8e57c688d84e`
- 92 `cfefed89f28a`
- 93 `39c5c3aeb4b0`
- 94 `c1e1f55f4171`
- 95 `45bdbca4f37e`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Verified the existing occupied-block scan in 91861d1dfb, the orphan sweep in 1b55bf30a5 and short-stack recovery in 35cd4518a7. Cleanup and acquisition now share a lock per project. The sweep rechecks each candidate and a lease that arrived while an earlier removal stalled survives. Tests also check the actual address after moving past three occupied blocks.

Proof in `toolkits/databases/index.test.ts`, `toolkits/databases/supabase.test.ts`.

# UPK-526 — The next turn sees the new role and carried tools

ID: UPK-526
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

Role changes were visible in the roster while the program still exposed the previous tools. Adding a toolkit to the same role was also missed.

## How it is proved

Exercise a change of role and a carry change between turns. Check the actual program, tools and instructions after refresh. Do not revive removed calls.

## Reports

Devbox, 3 filings. Last revision and report key prefix for each group

- 11 `10f439fc9540`
- 27 `e173e91b359a`
- 89 `24cf296bba5a`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Launches use the role’s full set of tools and skills, including carried toolkits. Tend checks again before a queued prompt or held retry reaches the program. A role change during a hold keeps the retry reachable. The tests cover changes before and after queueing, a linked parent and a reload with no changes.

Proof in `apps/daemon/src/tendies/index.test.ts`.

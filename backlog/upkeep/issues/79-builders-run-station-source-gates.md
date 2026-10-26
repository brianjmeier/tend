# UPK-79 — Builders run the repo-wide tests that read station source before they push

ID: UPK-79
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-138 (Upkeep keeper, report 55). Three installs failed on gates no builder ran before pushing: alpha.138 (station vocabulary, browser-bundle Node builtins, try-again ledger, after R-110 and R-115) and alpha.144/145 (station vocabulary, after R-101 added `context` identifiers to `safety/brian-said.ts`). The keeper fixed main by hand (18c67891, 15b2df0c) and reran the ten-minute gate each time. The builder skill (`upkeep/skill.ts`) named only `check-types`, `check-deps` and "the tests you touched", and the tests that read station source live under `tooling/` and `packages/`, outside any station directory.

## What

`upkeep/skill.ts` exports `STATION_SOURCE_TESTS`, the repo-wide tests that read station source (found by grepping `tooling/` and `packages/` for `examples/stations`), and the skill's Building gates line runs them in one `env -u CLAUDECODE bun test …` command. It takes about 60s; the change-selected release shards (`test-shards.ts receipt --selected-by-changes`) are only a receipt mode and run the whole `core` shard for any `tooling/` change, so they are too slow for every builder.

## Comments

- Tests: `upkeep/brief.test.ts` asserts the skill's gates contain the command and name station-vocabulary, harness-browser-safe and optimistic-by-default (fails before the fix). `tooling/station-source-tests.test.ts` asserts every listed path exists and every test under `tooling/` or `packages/` that imports from `examples/stations/` is covered, so a new importer cannot slip past (it fails until it lists itself). The repo-path checks live in `tooling/`, not the station, because the synced copy in the live setup has no tend tree around it.
- The command on main (cab5a74 + this change): 187 pass, 0 fail, 59s. With `export const context = 1` appended to `safety/brian-said.ts`: 184 pass, 1 fail ("every `context` left in current source is another sense, old data, or an alias"), exit 1.
- Landed in the commit that adds this ticket.

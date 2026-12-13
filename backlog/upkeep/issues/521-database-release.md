# UPK-521 — Release removes the right stack before the next build

ID: UPK-521
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P0

## Why

A lease read none with its old containers and volume still up. Asking again reused pre-edit migrations or a half-created stack. Earlier builds also failed on a missing template or competing prune.

## How it is proved

Check that removing the exact project removes its containers and storage. A new lease cannot overtake teardown or adopt an old stack as a fresh build. Editing a migration under the same name must change the resulting build. Preserve intentional idle restarts and unrelated stacks.

## Reports

Devbox, 12 filings. Last revision and report key prefix for each group

- 1 `c07bbd59ecdf`
- 18 `a7e288d41a19`
- 19 `637e660a20f8`
- 74 `22372cbbadb9`
- 75 `5b74528a0b91`
- 84 `5e139a4c747b`
- 85 `331689ea6e61`
- 96 `ce01f7e80d7e`
- 121 `c2b39bfd6961`
- 132 `756bf9c8d22b`
- 141 `c6f7fd3d9ca1`
- 143 `6b03f8e9a439`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. Release now finishes before another request can use the project. A fresh start checks for leftover containers and volumes even when status says down. Build and seed completion are recorded for the retained volume only. The tests cover a changed migration, failed cleanup, interruption during replacement and a genuine idle restart. The older template and prune paths were removed in eb9815c87e.

Proof in `toolkits/databases/index.test.ts`.

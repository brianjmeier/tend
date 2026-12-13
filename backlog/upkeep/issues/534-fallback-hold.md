# UPK-534 — A held Tendy can tell why no fallback ran

ID: UPK-534
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

Several roles stayed held for days despite a map of accounts. A working account outside the map did not establish that a mapped account was free.

## How it is proved

Check exhaustion across the configured accounts, the earliest retry, and the reason exposed to the caller. Never silently add an account outside the map.

## Reports

Devbox, 1 filing. Last revision and report key prefix for each group

- 23 `aa5d303d3e1f`

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. A hold names the mapped accounts and their reasons. Account recovery rechecks held routes. A failed launch leaves a spent route held, and a successful move retains the return timer. Tests prove a sign-in can free a fallback and a working account outside the map stays outside it.

Proof in `apps/daemon/src/tendies/routing.test.ts`.

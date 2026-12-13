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

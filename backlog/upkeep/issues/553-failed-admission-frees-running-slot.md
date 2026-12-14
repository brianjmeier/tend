# UPK-553 — A failed lease admission keeps its running slot until its stack is confirmed stopped

ID: UPK-553
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

Found while landing UPK-549. With `databases.maxRunning` at 1, a lease whose login admission fails leaves its stack running but frees its slot. Another holder can then start a stack, so more stacks run than the limit allows. Re-asking the original holder must also reuse its reserved slot, not wait behind another builder.

## How it is proved

A controlled regression at `databases.maxRunning` 1: a failed admission keeps its stack counted until a stop is confirmed, so a second holder waits. Re-asking the first holder reuses its slot without waiting behind another builder. A confirmed stop no longer counts. Disposable PostgreSQL only.

## Reports

None. Found in review of the UPK-549 landing, 14 December 2026.

## Comments

14 December 2026. Reserved to Codex's private Database lane, which has the regression and the code underway. Kept apart from UPK-552, which landed in 3cc27ea5c0.

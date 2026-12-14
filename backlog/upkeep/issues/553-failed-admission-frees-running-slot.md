# UPK-553 — A failed lease admission keeps its running slot until its stack is confirmed stopped

ID: UPK-553
Status: done
Landed: f8a71f404c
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

14 December 2026. Landed in f8a71f404c. A lease whose admission failed with its stack kept, or that is leaving, still counts as running. It keeps its slot through restart and retry, and a re-ask by its own holder takes that slot straight back without waiting behind another builder. A second holder waits through the release until the stack is gone. A confirmed idle stop or a shutdown seen by the watcher frees the slot. Grant and probe failures were both reproduced with two builders and one slot before the fix. Proof in `toolkits/databases`: "one slot stays with a failed grant/probe until its retry succeeds and the holder releases", "a watcher-confirmed shutdown keeps its volume eligible for resume without occupying the only slot" and "a confirmed idle stop frees the only slot, and a resume waits for the new holder".

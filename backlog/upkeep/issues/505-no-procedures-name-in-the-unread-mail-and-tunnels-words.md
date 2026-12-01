# UPK-505 — No procedure's name in the unread, mail and tunnels words a person reads

ID: UPK-505
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Blocked by: none

## Why

UPK-503 took the procedure's name out of the sentence for a far call that failed. The review of that batch found the same kind of name left in three other sentences a person reads: the route's refusal for unread mail ("… before it sent tendies.rename …"), the mail words ("mail.deliver about …"), and the tunnels toolkit's line, which says "stay up on local" beside "Home's machine" in one Health line. "No raw id on a surface a person reads."

## What

Each of the three says what was being done in the person's words and names the machine as the fault sentence does. One test over the words a person reads from these three fails on a procedure's dotted name or on `local`.

## How it is proved

Tests at the three sentences; the Health line in the composed test reads one way for one machine.

## Ref

`/Users/brianmeier/dev/tend-worktrees/ag-upkeep-VERDICTS.md`, finding 7. Also left by that batch: starting or stopping the linked machine that keeps Home says that machine's name, not "Home's machine" (finding 6: `apps/daemon/src/machines/start.ts`, `stop.ts` pass no Home).

## Comments
2026-11-29: filed when the batch joined main.

**Landed**: 30 Nov (FD-R300), for the unread refusal, the mail sentence (no id, a span in place of a raw time) and the tunnels and timeout lines in Health. What is left is on AFTER-149.

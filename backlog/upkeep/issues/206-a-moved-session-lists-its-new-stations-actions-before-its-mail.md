# UPK-206 — A session moved to another station lists that station's actions before its mail is spoken, and says so on its row when it can't

ID: UPK-206
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-306 (report 175). The PRs station adopted #4149's Workers builder (sess-4a3fc776-aaf6) as its fix session at 13:19Z while Pi was compacting it. `agentReach` settled the declaration for "prs" after a retry, then the daemon warned that the session "lists none of its station's actions (163 declared)". The session took no turn after that. Its row looked like an idle worker.

What was found:

- `noteToolsListed` and `noteActionsListed` ran on every read of the `tools` procedure. That included the daemon's own change-feed read (`daemon-server.ts` `readList`) and the bridge's background scope read (`apps/cli/src/mcp.ts` `scopeOf`). A read the program never saw counted as "the program listed its tools".
- The bridge announced `tools/list_changed` only when the daemon's scope differed from the last scope *it read*, not the last scope *its client listed*. When Pi missed the announcement (during compaction, for example), no later board change announced it again. Pi kept the Workers list.
- Nothing waited for a moved session to list again before its mail was spoken.
- The "lists none" warning fired once per session for the session's whole life, and nothing appeared on the row.

## What

- `tools` takes `{ peek: true }`. The daemon's feed read and the bridge's background read are peeks. A peek is not the program's listing and moves no listing wait. An empty input lists as before, so an older bridge behaves as it does today.
- The bridge (`tend mcp`) announces `tools/list_changed` when the daemon's scope differs from what it last read, or from what its client last listed. A missed announcement is repeated on the next board change until the client lists.
- `SessionHost` records the station each session's program last listed for. A live session whose holder differs from that station owes a listing:
  - On every state change while a listing is owed, it asks the session's bridge to read again (`subscribeRelists`). The daemon server turns that ask into a `changed` line on that session's board-changes feed. A compaction ending is a state change, so an ask the compaction swallowed is made again when it ends.
  - Mail to the session waits for the listing (`whenRelisted`) before it is spoken, for up to `FIRST_TURN_TOOLS_MS`. If the deadline passes, the wait gives up: the daemon logs it and the session gets the fault.
- A listing that holds none of the station's declared actions marks the session `markUnreachableActions`. Its row's glance line then reads "It can't reach its station's actions: its program lists none of them." A later listing that holds an action clears it. A change of station checks the listing again (the once-per-session warning is gone).
- `agentReach`'s retry is unchanged.

Tests:

- `apps/daemon/src/sessions/session-mail.test.ts`: covers the four cases in the spec:
  - a moved session is asked to list again, and its mail is spoken only after it lists Planner's actions
  - a move during compaction is asked again once compaction ends
  - a listing with none of the new station's actions faults the row
  - a second move checks the listing again

  It also covers the deadline give-up.
- `apps/daemon/src/conversations/conversation-host-surface.test.ts`: the fault shows on the glance line and clears.
- `apps/daemon/src/transport/procedures.test.ts`: a peek is not a listing.
- `apps/cli/src/mcp.test.ts`: a move the client has not listed is announced again on the next board change, until the client lists it.

## Comments

- Landed in the commit that carries this ticket (fix(daemon): a session moved to another station lists that station's actions before its mail is spoken).

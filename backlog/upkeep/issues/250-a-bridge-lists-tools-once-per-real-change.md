# UPK-250 — A session's bridge stops asking for tools on every change feed frame, and a session that owes a listing is asked again only when it changes

ID: UPK-250
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-356 (report 211). On dev-brian with alpha.194 (R-348 in), the daemon's main thread was 51–62% busy every minute, and chats loaded slowly behind it. The tally named `tools` from station "workers" ×62–131, "prs" ×50–62 and "safety" ×14–26, with only 3–6 catalogue builds per window. R-348's cache worked; the volume of calls did not drop.

What was found:

- Pi does not restart `tend mcp`. Each `pi` keeps one bridge for its life, and Pi's MCP client lists only on connect and on `list_changed` (`extensions/mcp/runtime.js`). Suspect (a) is ruled out.
- The bridge (`apps/cli/src/mcp.ts`) peeked `tools` on every frame of its changes feed (`announceIfChanged` → `api.peek`), up to once a second.
- `SessionHost` asked a session that owes a listing (it moved station, and its program has not listed since) to list again on every state write, anywhere on the board (`writer.subscribe` → `askRelist`). Each ask became a `changed` frame on that session's feed, so each owing bridge peeked once a second for as long as it owed.
- Since R-306, the bridge announced `list_changed` only when its peek differed from what it had shown. When the owing session's scope already matched, nothing was announced, the program never listed, the owing never cleared, and the peeks went on forever.
- Each cached answer was copied and JSON-encoded again on every call.

## What

- The bridge treats a changes-feed frame as "the list changed": it invalidates its cached list and announces `tools/list_changed`, without asking the daemon. The daemon already sends a frame to a session only when that session's catalogue changes, its credential stops resolving, or it owes a listing. The bridge reads `tools` only when its client lists. It peeks only once per feed connection, on the first frame, to catch a change made before the feed opened. A repeat announcement is held back until the client lists or a second has passed.
- `SessionHost` asks an owing session to list again once when it starts owing, then again only when that session's own record changes (a compaction ending, for example). An unrelated board write no longer asks it.
- A session's feed treats a credential that no longer resolves as a change, so a rotated credential is still announced.
- A cached agent catalogue answer is frozen and returned as is. `answerResponse` and the feed's hash encode a frozen answer once (`encoded-answer.ts`, `encodedJsonOf`). Remote routing copies the list before it adds a machine's tools.
- The busy tally splits each `tools` call by who asked: `feed reads`, `bridge peeks`, `<program> listings` (for example `pi listings`, `claude-code listings`), `terminal listings`, or `user or machine listings`.

`sessions.archived` is left to R-359, which is redesigning the archive.

Tests:

- `apps/cli/src/mcp.test.ts`:
  - five bridges see a hundred board changes without asking the daemon for tools, and one scope change costs each bridge one listing
  - the busy tally says who asked for tools
  - R-306: a move is announced again when the session itself changes, until the client lists it
  - a list during settling capabilities is retried on the timer
  - the test daemon now wires `agentToolInputs` and `subscribeRelists`, as the sidecar does
- `apps/daemon/src/sessions/session-mail.test.ts`: a session that owes a listing is asked again when its own record changes, not on every write to the board.
- `apps/daemon/src/transport/procedures.test.ts`: two cached answers in the same catalogue are serialized once, and a reload's answer is serialized again.

Size: install. After install the keeper checks the dev-brian tally: `tools` in single digits per minute, and the idle main thread under 20%. The tally's new tags show who is left asking.

## Comments

- Landed in the commit that adds this ticket.

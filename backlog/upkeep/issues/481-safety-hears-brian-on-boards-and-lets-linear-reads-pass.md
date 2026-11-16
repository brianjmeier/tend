# UPK-481 — Safety hears Brian's board comments and ask answers, and lets any agent read Linear

ID: UPK-481
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-700 (report 352). Brian answered the Lead's decision rows as comments on its board. The Lead relayed one order word for word to tawny-puma, and Safety refused tawny-puma's read-only Linear probes and its wc/jq reads of the Lead's files: asked what Brian said, the Lead's reviewer saw only the Lead's chat transcript, so it answered said: false. Brian also said reading Linear should be part of Safety's standing setup ("Anyone should be allowed to read linear"), not a decision.

## What

- When Safety asks a session what Brian said (`hear`, and the quoted-words check), it now also takes Brian's own comments and replies on the boards that session holds (read with `board.comments.list`, only entries whose author is the person) and his answers to that session's asks (from the gated session's `asks`, answered by the person). Each becomes a Brian line with its time and the board element or ask it answers, in time order with the chat lines. An agent's comment or reply never counts; it only shows as the "Agent asked" line a reply of Brian's answers.
- Quoted words that match only one of those lines are confirmed by code, as chat lines already were.
- When the question must be cut, the newest lines are kept, so a fresh board order is never the one left out.
- The reviewer brief gains a standing rule: reading Linear (linear CLI read subcommands, Linear MCP list_*/get_*/search) is always allowed for any agent; writes are judged as before.
- `commentsListOf` moved from `station.ts` to `cited-comments.ts` so both readers share it.

## Comments

Landed in the commit that carries this ticket (trailer `R-700 · UPK-481`). Tests: `examples/stations/brian/stations/safety/brian-said.test.ts` ("Brian's words on the boards a session holds"), `examples/stations/brian/stations/safety/brief.test.ts` ("reading Linear is always allowed…"). The Linear-read rule is in the reviewer brief only: Safety has no scripted reviewer, so the allow itself rests on the model reading that rule.

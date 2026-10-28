# UPK-220 — Stop interrupts the agent at once, every time

ID: UPK-220
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-324 (report 192). Pressing Stop showed "Stopping…" for a long time, sometimes tens of seconds, and on the devbox it could time out. Sometimes the agent kept going. Stop is one `sessions.recall` RPC, and "Stopping…" lasted until it returned. Before sending the interrupt, `recall` waited on `withdraw()` (up to 30 s on the program), and `stopTurn` waited on `writeSummary` through the shared state-write queue. For an unanswered message, the same RPC then waited on `untilTurnOver`, `readHistory` and a gated relaunch. A stop pressed while words were still being delivered returned with no abort and no latch, so the turn ran anyway. The interrupt was sent once. A failed acknowledgement cleared the stop latch, which disabled the grace fallback, and that fallback waited on the conversation gate. On the devbox, `sessions.recall` first waited on `collectArchived` across machines, had only the 5 s default deadline, and was not retried across a reconnect.

## What

- `conversation-host`: a stop sets the latch and sends the interrupt to the program before anything else. State recording follows the send (`writeSummaryReported`).
- `recall` answers `{ stopping, withdrawn }` as soon as the interrupt is sent. `withdrawn` holds the person's messages that Tend itself still held. Taking back what the program queued, and the unanswered message (`untilTurnOver`, `readHistory`, relaunch-rewind), runs afterwards as the entry's owned work. The words go into the person's draft through the daemon, so the renderer sees them in the normal conversation stream. An unanswered message with attachments is not taken out, because the daemon's draft holds only text: it stays as a plain stop.
- A stop pressed while words are being delivered (a `delivering` count around `promptLive`) latches. Once the prompt is sent and the turn is running, the interrupt goes out at once.
- Escalation: the latch stays even when the acknowledgement fails. After `STOP_GRACE_MS` the interrupt is sent again. After another grace the turn is put to rest without waiting on the conversation gate. Each step is logged in plain words. `sessions.abort` keeps answering with the acknowledgement's refusal.
- Devbox: `sessions.recall` for a session whose owner is already known is forwarded without collecting archives first; it collects only when the owner is unknown. It has a 15 s forward deadline and is retried across a reconnect (`rpc-reads`).
- Renderer: "Stopping…" clears when the RPC answers. If the turn is still running `STOP_GRACE_MS` later, it shows "Still stopping…" until the turn ends. `STOP_GRACE_MS` now lives in `protocol/wire-vocabulary`.
- New `ConversationRecallAnswer` type and wire decoder; the catalogue describes the new answer.

Tests: `conversation-host-stop-first.test.ts` (interrupt before any write, queue take-back or history read; a stop during delivery stops the turn it starts; a failed acknowledgement is resent, then the turn is rested), `conversation-host-recall.test.ts` (answers at once, words come back into the draft), `conversation-host-stop.test.ts`, `remote-routing.test.ts` (a stalled `sessions.archived` does not hold a recall), `rpc-reads.test.ts`, `SessionSurface.test.tsx` ("Stopping…" clears on the answer; "Still stopping…" after the grace).

Size: install.

## Comments

- Retrying `sessions.recall` across a reconnect is safe for the stop itself: a second interrupt is harmless. If the first answer is lost in transit, the person's messages Tend still held come back empty on the retry. That narrow case is not covered.
- Landed in the commit that adds this ticket.

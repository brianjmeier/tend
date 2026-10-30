# UPK-283 — Messages sent while a conversation moves to another agent queue and are delivered after the move, instead of being refused

ID: UPK-283
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-398 (report 233). While a usage limit's hand-off strategy moved a conversation, `prompt` and `steer` in `apps/daemon/src/conversations/conversation-host.ts` refused with "The conversation is moving to another agent after a usage limit; wait for the move to finish." Senders had to notice, wait and resend by hand. The same happened for the short "sending" window while the retained history is handed to the new program. Brian: "this should not be a thing, messages should just queue".

## What

- `prompt` holds a person's or an agent's prompt on the held queue while the strategy governs the conversation and answers `{ turn: "held" }`. The prompt shows in the conversation's queue. The hand-off's `finally` already calls `resumeHeld`, so the held prompts go in order to whichever agent the conversation is on, whether the move went through, stayed or failed. Mail was already held during the move.
- A steer of a held prompt during the move leaves it held and returns without error, so it goes once as a queued prompt after the move and is never held twice. Prompts carry no request id in this tree, so steering is the only path that could duplicate a held prompt.
- `HANDOFF_UNDER_WAY` is gone.
- `HANDOFF_UNCONFIRMED` refuses only a hand-off left "sending" with nothing being delivered (`isUnconfirmed`: lifecycle "sending" and `delivering === 0`). That state happens when the daemon stopped mid-send. The program may or may not hold the history, so sending again could carry it twice or not at all. The refusal text now says this. While a send is in flight, a prompt waits on the conversation's gate and goes once the receipt is confirmed. Mail on a held gate is held.

Tests (`conversation-host-usage-limit.test.ts`), with a fake strategy whose `handOff` is held open:
- a person's prompt during the move is answered held, shows in the queue, and reaches the agent the conversation moved to once;
- a person's prompt, a station's mail and a steer of the held prompt are delivered after the move, in order, each once;
- a move that fails delivers what was held to the agent the conversation stays on;
- a prompt sent while the history is "sending" is delivered once the hand-off is confirmed.
`conversation-host-switch.test.ts` still shows that a hand-off left unconfirmed after a restart is refused.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

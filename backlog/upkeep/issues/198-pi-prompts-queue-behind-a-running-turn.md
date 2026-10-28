# UPK-198 — A Pi conversation moves back to its returned agent while that agent is mid-turn

ID: UPK-198
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-299 (report 168). gilded-egret (sess-588f7d43-07c9, a Pi worker) waited for its agent after a fallback. When the agent came back at 11:05, moving the conversation back failed twice with Pi's "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.", so the conversation stayed waiting. `encodePrompt` (`packages/tend/src/pi-transport.ts`) set `streamingBehavior` only for a steer, so the move-back from `wakeHeld` (`apps/daemon/src/conversations/conversation-host.ts`), or any prompt landing mid-turn, carried none, and Pi refused it.

## What

- Every non-steer Pi prompt carries `streamingBehavior: "followUp"`; a steer still carries `"steer"`. Pi reads `streamingBehavior` only while it streams (`AgentSession.prompt`), so on an idle agent the prompt runs as before.
- Pi's "Agent is already processing" refusal is decoded as `refused` with `busy: "processing"`, beside the existing `"compacting"`; the daemon's event decoder accepts both.
- `promptLive` sends through `sendBehindTurn`: a prompt refused as busy processing is sent again once that turn ends, instead of failing the move.

Tests: `pi-transport.test.ts` (a start or queue prompt encodes `followUp`, a steer `steer`; the processing refusal is busy), `conversation-event.test.ts` (both busy values decode), `conversation-host-usage-limit.test.ts` (a held conversation whose agent comes back mid-turn takes its failed prompt when the turn ends, with nothing reported failed).

Size: install.

## Comments

- Landed in the commit that adds this ticket.

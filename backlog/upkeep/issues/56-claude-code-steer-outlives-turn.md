# UPK-56 — A Claude Code steer that missed its turn's last read waits for the next turn instead of going again

ID: UPK-56
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-114 (report 37): mail steered into a running Claude Code turn arrived
twice in the Upkeep keeper (sess-ec5199eb-7fca, messages 99 and 101). The
daemon logged "mail held for … was not spoken; it goes again: the turn ended
before the program read it".

Claude Code declares `liveHistory: "transcript"`, so `consumedAtSettle` in
`apps/daemon/src/conversations/conversation-host.ts` dropped every steer
still waiting when a turn settled, and mail-delivery sent it again.

The spec guessed that Claude Code shows a mid-turn steer in a shape
`consumed` cannot match. A live run of `claude -p --input-format
stream-json --replay-user-messages` with a `priority: "next"` steer showed
otherwise:

- A steer that lands before the turn's next tool result is replayed as a
  plain `isReplay: true` user frame with the same words. `consumed`
  already matches it.
- A steer that lands after the turn's last tool call stays queued in
  Claude Code. Claude Code emits the turn's `result`, then opens a new turn
  with the steer and replays it there. Tend had already dropped it at the
  first settle and resent it, so the program read it twice. (In the
  transcript file this shows as an `attachment` line of type
  `queued_command`.)

## What

- `ChildTransport.steersOutliveTurn` (in `packages/tend/src/machines.ts`)
  says that a steer left unread at settle stays queued in the program and
  opens its next turn. Claude Code's transport declares it.
  `expectConversationTransport` refuses a value that is not a boolean.
- `consumedAtSettle` leaves those steers waiting when the transport says
  so and the turn was not stopped. The next turn's replay marks them spoken
  through the existing `consumed` match.
- A steer the program never reads is still dropped and resent: on exit,
  on put-to-rest, or when the turn was stopped. Transports without the
  fact keep today's behaviour, including events-history transports.
- `tests/acceptance/agents/fake-claude.ts --steers-open-next-turn`
  reproduces the observed Claude Code behaviour.

Tests: `conversation-host.test.ts` › "a steer the turn's last read missed
opens Claude Code's next turn" (spoken once and read once; dropped when the
program exits first). The existing tests for steers on pi and
events-history transports stay green.

## Comments

- Fixed in the commit that adds this ticket (`fix(conversations): a Claude Code steer that missed its turn's last read waits for the next turn`). Size: install.

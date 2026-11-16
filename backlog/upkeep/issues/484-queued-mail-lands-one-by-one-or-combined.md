# UPK-484 — The sender chooses how queued mail lands: one by one, or folded with everything pending

ID: UPK-484
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-701 (report 346). Brian, 16 Nov: queued mail should come in two kinds the sender chooses. Mail delivery (`apps/daemon/src/sessions/mail-delivery.ts`, `deliver()`) handed every undelivered message past the watermark to the recipient as one folded turn, and `sessions.send` offered only `queue` and `steer`, so a Lead handed five pieces of work got all five at once.

## What

- `sessions.send` takes delivery `one-by-one` beside `queue` and `steer` (`SendDelivery`, `SEND_DELIVERIES` in `packages/tend`). `queue` folds with everything pending into one turn, as before; `one-by-one` lands as its own turn, the next only after that turn ends. The description and schema say so; an unknown delivery is refused. `sessions.prompt` keeps `queue | steer`. `when: "running"` with `one-by-one` is refused as a queued send is (`running-needs-steer`); the answer names `one-by-one`.
- `deliver()`: when any waiting message is `queue` or `steer`, everything waiting folds into one turn as before. When all are `one-by-one`, only the oldest is handed, `through` its revision. The next waits until the recipient is out of a turn, nothing handed is unspoken, and the turn that took the last one has been seen running and ended. A resting recipient is revived for the one message; a dropped hand-over forgets the wait.
- Stored mail meta accepts `one-by-one` (new state-document rung "mail may be sent to land one by one"); old `queue` reads as combined. The renderer's mailbox reader, `tend send --delivery` and the testing fake take it too.
- Station-sent mail keeps its delivery (`queue` or `steer`): nothing in `examples/stations` changes.
- The composer's people-queue does not share this path: the person's words go through `sessions.prompt` and the program's own queue (`ConversationQueued`, the outgoing-messages queued rows and kit `chat.tsx` `queued` read that), so they are left alone for Garden.

Tests: `apps/daemon/src/sessions/session-mail.test.ts` ("queued mail the sender chose to land one by one (R-701)"), `packages/tend/src/action-schema.test.ts`, `packages/tend/src/index.test.ts`, `apps/daemon/src/state/state-document-version.test.ts` (the one-by-one mail rung), `apps/cli/src/cli.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.

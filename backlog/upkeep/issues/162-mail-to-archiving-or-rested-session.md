# UPK-162 — Mail to a session that is archiving or put to rest says plainly what happens, and senders hear once the archive finishes

ID: UPK-162
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

Report 138 (R-248): mail for a session being archived logged "mail could not be delivered … is being archived" at error level 333 times over six days, and nobody told the senders once the archive finished. Mail held when a session was put to rest logged "held message(s) … were dropped" and then "was not spoken; it goes again", which contradict each other: the mail stays in the mailbox and goes when the session wakes. Every line fed the log watcher another report.

## What

- The session host reports mail readiness `archiving` while an archive holds the session, so delivery no longer tries to revive it. Delivery says once, at info level, `mail for "<id>" waits while it is archived.`
- When an archiving session leaves the board, delivery marks its queued mail undeliverable once ("it was archived before it read it."), and each agent sender is told. Nothing stays scheduled for it. A failed archive releases its hold and delivery looks again.
- Put to rest: `letGo` says at info level `<n> held message(s) for "<id>" went back to its mailbox because it was put to rest; they go when it is revived.` for mail. Delivery no longer logs `MailPutToRest`. Prompts that really are discarded (a person's held words, or mail held when a program exits) still say "dropped" at error level.
- Other readiness reasons are unchanged.

Tests: `session-mail.test.ts` (archiving waits with one info line; senders told once after the archive finishes), `session-host.test.ts` (a real archive hold makes mail wait and tells the sender), `conversation-host.test.ts` (put to rest: no error, no "dropped", mail spoken after wake; a dying program's held mail still says "dropped").

## Comments

- Landed in the commit that adds this ticket.
- Not covered: if the daemon restarts after an archive began and before it finished, nothing remembers the mail was waiting, so the senders are not told.

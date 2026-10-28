# UPK-229 — A fix press whose last fixer is gone starts a new fixer instead of refusing

ID: UPK-229
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-336. On dev-brian every `actions.prs.fix` on #3997 answered 'The session "sess-0a51c05b-f903" is not in the archive.' That session was #3997's previous fixer. It had pushed and then disappeared: it was neither live nor archived. `restoreForWork` (`stations/prs/io.ts`) rethrew "not in the archive" as a refusal, and the lane kept naming the old fixer, so every later press refused the same way. The DIRTY PR could get no fixer to rebase it.

The same path had a second fault. A re-brief at the same head restored an archived fixer, then relayed to it with the stale off-board record, which restored it again and was refused.

## What

- `restoreForWork` keeps its two tries for an archived session. A "not in the archive" answer is now the outcome `"gone"`. Send and relay raise the typed `SessionGone` (`lib/find-or-create-session.ts`), and `findOrCreateSession` treats it like not-archived.
- The lane store (`lib/lanes/store.ts`) treats `SessionGone` like a freed checkout. It drops that session from every lane that names it, abandons the lane's reserved assignment, and logs "the previous worker <id> is gone, so a new worker starts". It then runs the press once more, so the words wait for a fresh worker under the same lease and fence. Every lane that reuses its last session goes through this path: relay, re-brief, start and say.
- A press's answer says what happened: `relayed to <id>`, `brought back <id>`, `started a new <lane> worker`, `a new <lane> worker starts (the previous worker <id> is gone)`, or `the <lane> lane starts on its next pass`.
- After a re-brief restores the fixer, the relay uses the session as on the board, so the fixer is not restored twice.

Tests: `stations/prs/presses.test.ts` ("Fix with words on a PR whose last fixer is recorded": gone, archived, live), `stations/prs/io.test.ts` (gone after one try, typed), `lib/lanes/gone-checkout.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.

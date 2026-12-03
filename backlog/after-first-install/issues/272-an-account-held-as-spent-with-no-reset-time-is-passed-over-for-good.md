ID: AFTER-272
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# An account held as spent with no reset time is passed over for good

**Why**: Brian, 3 Dec, with the note of a conversation that Tend moved from Claude Code on one account straight to Pi on a key: "this looks like a bug. The config of the fallbacks is from premium-seat to theo-ultra and theo-ultra still has usage...". Read in the code, not seen in his records (they are not mine to read): when a program refuses for a limit and names no reset time, and the account declares no daily reset for that window, Tend keeps the account as spent with no end (`markOf` in `apps/daemon/src/models/ledger.ts`; Claude Code's plain `rate_limit` error becomes exactly that refusal, `packages/programs/src/claude-code/translate.ts`). Nothing ever ends such a hold: it is written in one place (`markAccount`, `apps/daemon/src/models/index.ts`) and taken away only when the account is removed. No turn is tried there again, since every walk of the Accounts map takes only accounts that are free (`otherIn`, `apps/daemon/src/models/routing.ts`), and a turn that went well there would not clear it either. So one such refusal, even a passing one, takes a card out of every fallback for good, while the account works. Settings says of it "checking until it answers" (`apps/app/src/descriptions/parts/settings/accounts.tsx:49`), and nothing checks.

**What**: An account is held as spent until a time, never without one. When the program named none, Tend holds it for a stated time and then lets the map try it again, and Settings says when. An account he knows is free again does not stay out of his fallbacks.

**How**: Subtract first: a hold for a limit with no end goes away as a state. `markOf` gives a limit refusal that named no reset, on an account that declared none, an end of its own (lean: one hour; five minutes, the hold a refused launch gets, would bring a conversation back and forth while a real limit lasts). "Signed out" and "credit or spend limit" keep no end: the first is ended by a sign-in, the second by nothing today, which is the same fault for a key he topped up and is named here, not fixed. The words "checking until it answers" go with the state they described. The retry of a turn stays as it is ("the provider named no reset, so its fallback map decides"). Not in this ticket: a press or tool that frees an account by hand; a line in the move's note saying why a nearer card was passed over, which would have answered his question on the spot.

**How it is proved**: Failing first. In the ledger's test: a limit refusal with no reset on an account with no declared reset is held until one hour on, not without end. In the routing's test: with the first account spent and the second held that way, a refusal on the first moves to the third; an hour later the same refusal moves to the second. In Settings' test the words name the time. A reviewer reads it before it lands, since it changes what moves a Tendy.

- 3 Dec, 13:09: filed on his word (FD-R535).

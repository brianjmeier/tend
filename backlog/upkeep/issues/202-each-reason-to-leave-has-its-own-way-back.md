# UPK-202 — Each reason to leave has its own way back, and Tend shows "free again at"

ID: UPK-202
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-302 (report 171), slice 2 of the fallback design (`.scratch/fallback-model/design.md`, §2 Window/Availability/Reason, §5 slice 2, review fixes B1/S8/S9). `pi-transport.ts` read every 429 and 401 as one spent limit in an unnamed window (`ACCOUNT_REFUSED`), and `agent-policy.ts` then held the credential for five hours (`UNMEASURED_HOLD_MS`) unless a probe watched it. A one-minute LiteLLM rate limit took a key out for five hours, a daily budget came back at a guess instead of LiteLLM's 00:00 UTC reset (21:00 Buenos Aires), and an expired key looked like a usage limit. Nothing showed the person when a credential frees up.

## What

- Pi transport, three reasons: a 429 whose error says `ExceededBudget` or `Budget has been exceeded` (LiteLLM's key and user budget wording) is a spent `budget` window; any other 429 is `rate_limited`; a 401 or "Your authentication token has expired" is `signed_out`. The memo carries which (`refusedBy`), not a boolean.
- A credential declares when a window resets: `CredentialAvailability = { kind: "scheduled", window, at: "HH:MM", zone }`, stored on its record in `accounts-v1.json` (records written before load with none), set by `accounts.schedule` (the person's alone, refused for `own`, a bad time or zone, an unknown credential). Settings › Accounts has "Set daily reset" / "Resets daily 00:00 UTC" beside each key tag.
- `conversations/agent-availability.ts`: `markEndOf(limit, nowMs, availability, isProbed)` ends a mark at the provider's reported reset (always wins); else the next scheduled reset for that window in its zone, computed with `Intl`; a spend within `RESET_GRACE_MS` (10 min) of the last scheduled reset is a short hold (`RATE_LIMIT_HOLD_MS`, 5 min), not tomorrow; else a probe; else `rate_limited` holds 5 min and other windows their length or five hours, as before. `freeAt(credential, ledger)` is the latest end over the credential's marks (`null` when a probe or sign-in decides). It replaces `exhaustedUntilOf`; `returnDueAt` reads `freeAt`; `windowLengthOf` and `UNMEASURED_HOLD_MS` moved with it.
- The held conversation's `waitingForAgent` carries `waitsFor: "sign-in"` when only a sign-in frees it. The lane says "Waiting for an agent: free again at 21:00" / "checking until it answers" / "until you sign in", and Settings rows "Limit reached · free again at 21:00" / "Signed out · until you sign in", on the person's clock (`ViewerZoneContext`, the browser's zone by default).
- ADR `2026-09-30-agent-policy.md` amended (Decision 6's Pi classification, "Each reason has its own way back").
- Not in this slice: the routing module, move-up-to-best, ladders, fences, pins.

Tests: `pi-transport.test.ts` (budget 429 in both LiteLLM wordings, plain 429, 401 and expired token), `agent-availability.test.ts` (fixed clock: budget 429 at 17:20 UTC on a 00:00 UTC schedule, and the same schedule declared as 21:00 Buenos Aires, frees at 00:00 UTC; a plain 429 in 5 min; a budget 429 at 00:03 UTC holds to 00:08; a reported reset beats the schedule; a weekly and a five-hour mark free at the later), `agent-accounts.test.ts` (declared resets persist, show on rows, clear, refuse bad input), `procedures.test.ts` (`accounts.schedule`), `conversation-host-usage-limit.test.ts` (a budget limit marks until the declared reset; the signed-out glance waits for a sign-in), `free-again.test.ts`, `AccountSettings.test.tsx` and `SessionSurface.test.tsx` ("free again at 21:00" for a Buenos Aires person; setting and clearing a tag's daily reset).

Size: install.

## Comments

- Landed in the commit that adds this ticket.

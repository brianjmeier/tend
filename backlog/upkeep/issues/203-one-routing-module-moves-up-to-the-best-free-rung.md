# UPK-203 — One routing module decides when a conversation leaves and comes back, and moves it up to the best free rung at every reset

ID: UPK-203
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-303 (report 172), slice 3 of the fallback design (`.scratch/fallback-model/design.md`, §2 "The interface" and "The walk, stated once", §5 slice 3, review fixes S5/S10/S11, Brian's decisions). A conversation that fell back went back only to `run.fallbackFrom`, the first rung it left, never to a higher rung that freed first: with Claude account 2 resetting before account 1, a Workers conversation stayed on LiteLLM. Held conversations already picked the best free rung, so the two paths disagreed. Every conversation armed its own timer, so at a reset they all relaunched on one key at the same second. The walk was spread across `moveOnLimit`, `returnWhenDue`, `armReturn`, `armReleasedReturn`/`reviveReleasedHome`, `armHeldWake`/`wakeHeld`, `fallbackFromAfterWake`, `candidatesOf` in `conversation-host.ts` and `nextFallback`/`returnDueAt` in `agent-policy.ts`/`agent-availability.ts`.

## What

- New pure module `apps/daemon/src/conversations/agent-routing.ts`: `decide({ standing, event, ladder, fence, ledger })` → `stay` | `move { to, why }` | `hold { until }`, with `event` a `limit` reason, `wake` or `idle`; `markLeft` → the `Mark` to commit; `allowed(fence, route)`; `soonestFreeAt`. On a reason: the first free allowed rung but the current one, else hold until the first rung frees (`null` when only a probe or sign-in can tell). On idle or wake: if a rung ranked above the current one is free, the best free rung. A reported reset already past holds `RATE_LIMIT_HOLD_MS`.
- `conversation-host.ts` adapts: every leave, held wake, released return, revive and idle goes through `decide`; the host is the only ledger writer. One timer for held, released and running conversations, armed at the next moment a credential frees or a failed move retries. One move queue per target credential, two at a time. Handoff carry stays in `handOffOnLimit`. A warning move under rules that move marks the warned window until its reset. Deleted: `nextFallback`, `returnDueAt`, `returnWhenDue`, `armReturn`/`armReturnAfter`, `armReleasedReturn`/`reviveReleasedHome`, `armHeldWake`, `fallbackFromAfterWake`, `candidatesOf`, `returnAfterClear`, `returnsTried`.
- Session record: `run.fallbackFrom` becomes `run.home { kind: "ladder" }` (routing) and `run.leftFrom` (what the lane says; a refusal's way back). State rung 31 → 32 migrates it; a refusal's record keeps only `leftFrom`. Reaching the ladder's top clears both. Until the pin (case 5) a hand move keeps `home`.
- Inputs until case 4: the machine's single fallback ladder, the allow-everything fence plus `isRungOffered`.
- ADR `2026-09-30-agent-policy.md` Decisions 4 and 7 amended; new ADR `2026-10-28-agent-routing-and-credentials.md` (route, credential, window and availability, reason, ladder, fence, home, pin).

Tests: `agent-routing.test.ts` (Workers' day work → personal → tend-base → tend-backup, back to work at 16:30, still on work at 21:00; account 2 freeing before account 1 moves to account 2, then account 1; seeded property test over reasons, resets and fences), `conversation-host-usage-limit.test.ts` (a conversation moves up to whichever higher rung frees first; at a reset six conversations move back at most two at a time, red at ten; the hand-move test rewritten to the new rule with the pin marked as case 5; mid-turn returns wait for the settle), `state-document-version.test.ts` (the rung turns `fallbackFrom` into `home` + `leftFrom`).

Size: install.

## Comments

- Landed in the commit that adds this ticket.

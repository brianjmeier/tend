# WC-13 — A delegate request replayed after a restart starts a second Worker

ID: WC-13
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-22
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Workers mints the slot during admission — `examples/contexts/brian/contexts/workers/lib/worker-launch.ts:214`
(`const slot = createSlot()`) — and the request is settled only after the launch resolves:
`examples/contexts/brian/lib/delegate-requests.ts:69` (`inbox.settle(pending.id, await answerOf(pending, launch))`).
A daemon stop between those two points leaves the request pending with a worker already
admitted. On the next tick the pending request is launched again and receives a *fresh* slot,
so the requesting station pays for two workers on the same goal and stamps only the second.
The request id never reaches admission (`examples/contexts/brian/contexts/workers/context.ts:288`),
so there is nothing for a replay to match against.

Every station that asks Workers for a Worker shares this: Backlog's Start has it today, and
the Day station's `plan` press would inherit it.

## Outcome

Replaying a delegate request answers with the worker that request already started. One
request is one worker, across a restart.

## Acceptance criteria

- [x] The durable request id reaches admission, and admission is idempotent on it: a second
      launch for the same request id returns the existing slot instead of creating one.
      `examples/contexts/brian/contexts/workers/context.ts` passes `requestId: request.id`;
      `lib/worker-launch.ts` `accept` answers with the slot a roster entry already holds for it
      (`RosterEntry.requestId`, decoded in `lib/roster-shape.ts`).
- [x] A test that admits a worker, drops the process before `settle`, and replays the pending
      request — one slot, one session, red before the fix. `lib/worker-delegation.test.ts`
      ("… one slot, one session (WC-13)", two fresh controllers over one roster) and
      `contexts/workers/tend.context.test.ts` (the loop over a request put back to pending).
- [x] The requesting side tolerates an answer it has already seen (settling twice is a no-op,
      not a refusal). `lib/delegate-requests.ts` `launchRequested` leaves an answer another tick
      wrote standing (`lib/delegate-requests.test.ts`, two overlapping ticks); Day reads an
      answer only while its stamp is `asked` (`contexts/day/start.test.ts`).
- [x] Backlog's Start and the Day station's `plan` both go through that path; no caller keeps
      its own replay guard. Both open through `delegations(...).open`; Day's Start, Delegate to
      a worker and Plan with a worker (A7) all do.

## Comments

- 2026-09-22 — Found by the adversarial review of the Day design (Codex `gpt-6-astra`,
  read-only at 41ea2125) and re-verified at HEAD before filing. Brian's ruling: fix it in the
  same PR as the Day station.
- 2026-09-23 — Fixed with the Day station's A7 (Start a worker from a block), as ruled.

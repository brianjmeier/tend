# UPK-173 — Mail to a session that is compacting or switching its program waits quietly, and surfaces once only if that sticks

ID: UPK-173
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-260 (report 148), with R-263 merged in. The log watcher read five `[tend] mail could not be delivered…` error lines for sess-70e200a9-b2d6 as a session stuck in compaction for six days. The devbox log showed one routine compaction: Pi refused the prompt with "Cannot submit a prompt while compaction is in progress", and mail delivery logged that refusal at error level on every ladder retry until compaction ended. R-263 was the same pattern on sess-481fd624-3ec3. Tend's own conversation host refused with "The conversation's program is being switched", and delivery logged four errors before the switch settled. Delivery recognised only `TurnNotRunning` as a busy state. Both refusals reached it as untyped errors.

## What

- One typed busy refusal: `ProgramBusy {sessionId, reason: "compacting" | "switching-program"}` sits next to `TurnNotRunning` in `packages/tend/src/turn-running.ts`. Its message is the refusal's own words.
- The Pi adapter marks a prompt, steer or follow-up refused because of compaction with `busy: "compacting"` on the `refused` event. The event decoder and `CommandOutcome` carry that mark, and the conversation host turns it into `ProgramBusy`. The host throws `ProgramBusy("switching-program")` at its source in `speakInto`. Delivery never matches on message text.
- Mail delivery treats `ProgramBusy` like a running turn. The mail stays queued, nothing is logged, and no ladder timer is armed. It goes again on the session record's next change: compaction ending, or the switch settling.
- `MAIL_BUSY_STUCK_MS` (10 minutes) bounds the wait. Past it, delivery logs one warning naming the session and how long it has waited. It calls `markBusyStuck`, and the session's glance line then reads "Compaction has run over 10 minutes; mail to it waits until it ends." (or the switch's equivalent) until the busy state ends. Retries do not repeat the warning.
- Out of scope: the log watcher's miscount ("338 times over six days").

Tests: `packages/tend/src/pi-transport.test.ts`, `apps/daemon/src/sessions/session-mail.test.ts` (compacting, switching, the bound, other failures unchanged), `conversation-host-surface.test.ts` (the glance line), `conversation-host-switch.test.ts` (mail mid-switch is refused as busy).

Size: install.

## Comments

- Landed in the commit that adds this ticket.

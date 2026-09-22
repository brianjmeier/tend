# CS-16 — Mail committed just before a restart is never delivered

ID: CS-16
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-22
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Delivery seeds its per-session watermark at boot from each mailbox's *current* revision:
`apps/daemon/src/sessions/mail-delivery.ts:136` sets `handed.set(session.id, session.mail?.revision ?? 0)`
for every session on the board and in the archive. A message that committed to the mailbox
but had not been handed to the agent when the daemon stopped is therefore behind the boot
watermark, and is never delivered — the sender sees a durable commit and the recipient hears
nothing.

The gap is invisible to a sender that treats the commit as delivery. `sessions.send` answers
once the message is durable (`apps/daemon/src/sessions/session-mail.ts`), which is the right
contract; nothing today separates *accepted* from *handed to the agent*, so no caller can
tell that a restart swallowed one.

Found while designing the Day station, whose boundary mail (a block ending, a north change)
is exactly the case that must survive an install or a crash: a worker that never hears its
block ended keeps building past a boundary Brian set. Day is proposed with an at-least-once
outbox of its own, which retries — but only because it does not trust this path.

## Outcome

Mail that committed before a restart is delivered after it, or the sender can see that it was
not. Durable storage stops implying durable delivery by accident.

## Acceptance criteria

- [ ] A test that commits mail to a resting session's mailbox, restarts the daemon, revives
      the session and expects the agent to receive it — red against today's watermark seed.
- [ ] Delivery progress is persisted (per session, the revision actually handed over), and the
      boot seed reads that record rather than the mailbox's latest revision; an archived
      session that returns still does not re-receive mail it already had.
- [ ] A message that cannot be handed over says so in the daemon log with the session id and
      the reason, once per session per boot.
- [ ] The test suite covers the crash-between-commit-and-hand-over ordering, not only the
      happy restart.

## Comments

- 2026-09-22 — Found by the adversarial review of the Day design (Codex `gpt-6-astra`,
  read-only at 41ea2125) and re-verified at HEAD before filing. Brian's ruling: fix it in the
  same PR as the Day station, since Day is the first station whose correctness depends on it.

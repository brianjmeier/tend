# CH-10 — An open conversation paints new replies after a daemon restart

ID: CH-10
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Chat surface](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

After Tend's daemon restarts, a conversation that stays open in the renderer shows no new replies.
The person sends a message, the agent answers (the answer is in the daemon and shows after a
reload), but the open transcript does not paint it until the page reloads. This was confirmed on
main `c81663e3` as well as on #307's branch. The tour's move-then-revive videos reload the page
after the restart for this reason.

The cause is not yet known. The first place to look is how the renderer's daemon client
re-establishes an open conversation's stream after the connection drops and comes back.

## Outcome

After a daemon restart, an open conversation picks up where it left off without a reload: the
person's next message and the agent's replies paint as they arrive, on desktop and on the phone.
Nothing that arrived during the restart is lost or shown twice.

## Acceptance criteria

- [ ] The root cause is named in a comment on this ticket.
- [ ] A behavior-first test with an injected daemon connection: a conversation is open, the
  connection drops and a new daemon comes up, a reply is then produced, and the open transcript
  shows it without a remount. No mocks or fake timers.
- [ ] No duplicated or missing transcript entries across the restart; a test proves it.
- [ ] An acceptance scenario (`tests/acceptance/`) restarts the daemon under an open conversation
  and sees the next reply.
- [ ] Visual proof, before on main and after, on desktop and phone: restart the daemon with a
  conversation open, send a message, and show the reply painting (video) with no reload.

## Evidence

The tour's evidence folder:
[`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/`](https://github.com/brianjmeier/tend/tree/claude/provider-feature-linear/backlog/cli-first-citizen/evidence/2026-09-23-307-rulings)
(finding 5 in its `README.md`). Open these files there:

- `finding-main-c81663e3-no-reply-painted-after-restart.png`: main, no reply painted after a restart.
- `finding-pr307-no-reply-painted-after-restart.png`: #307's branch, the same.
- `desktop-light-07-move-then-revive.webm`, `phone-dark-07-move-then-revive.webm`: these reload the
  page after the restart to work around this bug.

## Comments

- 2026-09-23 — Filed from PR #307's UI tour. Confirmed on main `c81663e3`.

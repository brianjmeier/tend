# ST-04 — Answer a worker where you are: the quick reply

ID: ST-04
Status: ready-for-agent
Type: task
Created: 2026-09-18
Blocked by: [HR-01](../../human-requests/issues/01-authored-request-reply.md)
Spec: [Stations](../spec.md)
Was: HR-04

## Problem

A question from a worker is a red mark on a row, and answering it means
leaving your desk to open that worker. Brian at 33:23: "I even thought about
getting like a small pop up here, like a mini chat interface. If someone has a
question and then I answer right away and then I come back to what I'm
supposed to doing." This is frame 0:00 of the demo (ST-01) and the first
beyond-chat thing a stranger should feel.

## Outcome

From any screen a question is answered in two presses without navigating; the
reply travels through HR-01's authored request; the desk behind it never
changes.

## Acceptance criteria

- [ ] A pop-over opens from the mark, anchored to the row (Quick reply
  artboard): the ask in ink, its age, a composer, `Reply` as the lead press
  with a glyph, `Open its desk` as the quiet door. On send the mark clears and
  the desk behind it is untouched.
- [ ] The reply is the authored request's reply (HR-01), not a new
  conversation turn; a stale or already-answered request is refused with the
  reason, never re-asked.
- [ ] The same card is the pop-over from the sidebar mark and the phone's
  notification (HR-02's surface); drafts survive a reconnect.
- [ ] Keyboard: the composer takes focus on open, ⌘↵ sends, Esc closes without
  sending.
- [ ] Verified with the desk open on another worker: the reply lands on the
  asking worker, the open desk did not move.

## Comments

2026-09-18 — Filed from the canvas (HR-04, Quick reply artboard) into the
Stations project.

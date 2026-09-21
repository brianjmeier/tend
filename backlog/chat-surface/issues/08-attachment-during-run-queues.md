# CH-08 — An attachment sent during a run is queued, not refused

ID: CH-08
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Chat surface](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Sending a message with a file attached while the agent is mid-turn is refused with
`Attachments ride only an ordinary prompt — send them after the run settles.`
(`packages/renderer/src/chat/chat-session.ts`, `sessions/SessionSurface.tsx`; the daemon's
own sentence in `conversations/conversation-host.ts` is `Attachments ride only an ordinary
prompt, not a steer or follow-up.`). Brian, 2026-09-21: that "should not happen" — the person
has the file in hand now and is told to come back later. Words alone during a run queue as a
follow-up ("Queued…"); a file is the only thing the composer refuses.

## Root cause

pi's `steer` / `follow_up` carry text only, and the daemon refuses rather than drop the
images and report success. The renderer refuses earlier with the friendlier sentence. Nothing
holds the attachment until the run settles.

## Outcome

A send with attachments during a run is queued like any follow-up: the bubble shows
"Queued…", the daemon holds the words and the claimed files, and when the run settles it
delivers them as one ordinary prompt with the attachments — exactly once, in order with the
other queued follow-ups. A steer (interrupting) with attachments may still be refused with
the daemon's sentence, since a steer cannot carry files; the composer offers queueing instead
of refusing.

## Acceptance criteria

- [ ] `chat-session.ts` `send` with attachments and `mode: "follow-up"` queues (no refusal);
  `SessionSurface`'s early toast goes.
- [ ] The daemon holds an attachment-carrying follow-up until the turn ends and delivers it
  as an ordinary prompt with the claimed files, ordered with text follow-ups; a test: words
  queued, then a file queued, then the run ends → two prompts in that order, the second with
  the image.
- [ ] Compaction keeps its own refusal sentence (`Attachments cannot queue during compaction`)
  or joins the same queue — decide and pin.
- [ ] Harness: the chat-send fixture gains a "run in progress + attach" state; evidence at
  desktop and phone widths.

## Comments

- 2026-09-21 — Filed from Brian's report during the alpha.43 QA.

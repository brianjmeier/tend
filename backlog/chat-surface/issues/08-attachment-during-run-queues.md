# CH-08 — An attachment sent during a run is queued, not refused

ID: CH-08
Status: done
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

The daemon refused because "pi's `steer` / `follow_up` carry text only" — true once, stale now:
the installed pi (0.85.1 on the Mac, 0.84.2 on dev-brian) passes `images` through on a steer
or follow-up (`agent-session.js` `_queueFollowUp(expandedText, currentImages)`), and the
non-image files were never more than manifest lines in the message text. Three layers refused
what the agent would have taken: the daemon's `prompt`, `chat-session.ts` `sendPrompt`, and
`SessionSurface`'s early toast.

## Outcome

A send with attachments during a run queues like any follow-up ("Queued…", or steers while
an ask stands), and pi takes the words and the images together when the turn ends. The one
refusal that remains is compaction (pi takes no words then).

## Acceptance criteria

- [x] The three refusals go (daemon `prompt`, `chat-session.ts`, `SessionSurface.tsx`);
  compaction keeps `Attachments cannot queue during compaction — send them after it finishes.`
- [x] Daemon test: a picture on a follow-up queued during a held turn plays with its image
  (fake-pi keeps images beside a queued message, like pi).
- [x] Renderer test: a picture mid-run steers with its attachment; no notice.

## Comments

- 2026-09-21 — Filed from Brian's report during the alpha.43 QA.
- 2026-09-21 — Fixed the same evening: the refusal was stale against pi, not a missing queue.

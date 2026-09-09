# Make chat sending feel immediate and keep each message in one place

Status: ready-for-human
Type: task

## Report

Brian reports a pause after clicking Send with no apparent optimistic feedback.
Sometimes a message appears in the conversation while its text remains in the
composer. This makes it unclear whether the click worked and invites duplicate
sends.

## Implementation

Implemented after Brian approved the code map and cleanup on 2026-09-09.
Ready for review. See [verification and screenshots](../verification.md).
Pull request: [#94](https://github.com/brianjmeier/tend/pull/94).

Source inspection found that `packages/renderer/src/sessions/SessionSurface.tsx`
clears the draft before awaiting the ordinary prompt, and
`packages/renderer/src/chat/chat-session.ts` publishes an optimistic entry before
awaiting the transport. Regression tests reproduced why that was insufficient:
an idle draft snapshot erased outgoing messages; a delayed draft echo refilled
the cleared composer; and a late prompt error restored already-confirmed text.
The five initial regression tests failed before implementation.

Draft editing and serialized persistence now have one owner (`chat-draft.ts`).
Outgoing messages, attachment references, queue observation and delivery state
have one owner (`outgoing-messages.ts`). The controller's versioned `submit`
consumes one edit and publishes its outgoing row together; the surface no longer
synchronizes another copy of the draft or restores prompt text on RPC errors.

## Accepted experience and delivery limitation

- One accepted click or Enter clears the submitted text and attachments and
  shows exactly one outgoing message in the same visible update.
- While delivery is pending, a quiet text label reads “Sending…”. The composer
  remains focused and ready for the next message.
- Confirmation updates that same message in place. No duplicate, disappearance,
  jump, or later clearing of a newer draft. Normal success needs no toast.
- If the agent is busy, show the existing queued-message placement with “Queued”
  once accepted; do not imply that the agent has read or acted on the message.
- Local validation refuses admission while leaving the text and attachments in
  the input. After admission, prompt errors retain the outgoing message and its
  attachment references rather than restoring text into the composer.
- An uncertain delivery outcome must not be called a confirmed failure or cause
  a blind duplicate retry. Resolve its status using the available delivery
  identity/acknowledgement mechanism before offering a safe retry. The present
  `Promise<void>` / plain-Error prompt contract does not distinguish refusal from
  a lost response, including a Pi request timeout. This fix therefore shows
  “Delivery unconfirmed” with a read-only “Check delivery” action, never an unsafe
  Retry button. Stream confirmation wins over a late error.
- Repeated clicks for the same submission must not create duplicates; distinct
  intentional messages, even with identical text, must remain distinct.
- Status is conveyed in text and announced accessibly, without stealing focus.

## Reproduction and verification

Use an isolated development fixture; never use or modify `~/.config/tend/`.

1. Record the affected surface/build and reproduce click-to-send and Enter-to-send
   with screenshot or recording evidence of the intermediate visible states.
2. Exercise delayed acknowledgement and transcript updates in both orders,
   including transcript arrival before acknowledgement and a late request error.
3. Repeat while the agent is idle, running, or compacting; include attachments,
   rapid clicks, and typing a second draft while the first send is pending.
4. Identify the actual failure and add a behavior regression test that fails
   before the fix, then verify the proposed visible handoff and recovery behavior.

## Remaining scope

- No open decision blocks the renderer fix.
- A future safe retry flow requires an end-to-end submission receipt. Display
  reconciliation still uses newly observed payload occurrences within an epoch;
  this is not a transport idempotency guarantee. An unconfirmed send from an old
  epoch stays unconfirmed instead of being matched against replayed history.
- Pending outgoing custody is renderer-local; it is not a durable cross-restart
  outbox. This change does not claim to add one.

## Comments

2026-09-09: Created from Brian's report. UX proposal awaiting discussion;
implementation and PR deferred at the explicit “no coding just yet” checkpoint.

2026-09-09: Brian approved implementation after reviewing the code map. The agent
reproduced the failures before fixing them, implemented the ownership cleanup,
and verified desktop and phone behavior in an isolated browser fixture.

2026-09-09: Brian requested local draft authority through disconnection. The
renderer now retains unsynchronized edits, fences old-channel save responses,
and writes the latest draft automatically after reconnect. Cross-device sharing
resumes after synchronization.

2026-09-09: An isolated reviewer requested an idle/reconnect snapshot correction
for identical-message confirmation, then approved the whole corrected PR. The
full suite passed with 4,427 passes, 99 skips, and zero failures. Brian authorized
publishing the follow-up and marking the PR ready once verification and isolated
review approval were complete.

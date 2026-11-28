ID: FRAME-22
Status: needs-triage
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: Brian's word
Spec: [The app drawn from the kit](../spec.md)

# The conversation beside the board stops following new words after a scroll

**Why**: Seen once on 0.1.10 (28 November): after scrolling the conversation column up and back down, a message sent from its composer and the Tendy's answer were added below the fold, and the column stayed where it was until scrolled by hand.

**What**: A message the person sends always brings the column to its end; an answer follows while the column is at its end.

**How it is proved**: A test that scrolls up, scrolls back, sends, and finds the new words in view.

**Ref**: the `Conversation` part FRAME-17 added; `apps/app/src/conversation`.

## Comments

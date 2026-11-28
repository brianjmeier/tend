ID: FRAME-22
Status: in-review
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

2026-11-28: built on brian/night-talk. Cause: following came back only from a scroll event within 48 px of the end, a send never brought it back, and every render acted on the last scroll event's verdict, so a person who came back short of the end (60 px on the scratch daemon) had the send and the answer land below the fold. Now a message the person sends brings the conversation to its end, and the transcript reads where the log sits before it follows or holds; one mechanism, column and talk panel alike.

2026-11-28, review fixes: following reads which way the log moved (a nudge up stops it; a scroll down to the end it reached follows, even as a tall answer lands), and only words this window sends bring the page to its end, not ones queued from the phone or another window.

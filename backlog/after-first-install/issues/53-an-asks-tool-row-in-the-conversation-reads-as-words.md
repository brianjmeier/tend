ID: AFTER-53
Status: ready-for-agent
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# An ask's tool row in the conversation reads as words, not as raw input

**Why**: When a Tendy raises an ask, the conversation shows the tool row as "command running" with the raw input (`"question": "Go on?"`) under it. With the ask's card and the composer's placeholder that names the question, the question is on one screen three times, once as raw JSON.

**What**: The row for a Tendy's ask reads as one line of words (that it asked, and the question's title), like the rows for mail and for a drawing, with no raw input. Nothing else changes: the ask's card stays the place to answer.

**How it is proved**: A test through the transcript with an ask row from each program's shape reads the line and finds no JSON.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK-REPORT.md`, findings 7 and 17, shot `41-bubble-reading-1440-light.png`.

## Comments
2026-11-29: filed from the first look by eye at the canvas line on a scratch daemon.

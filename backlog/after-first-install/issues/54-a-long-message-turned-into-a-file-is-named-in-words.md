ID: AFTER-54
Status: ready-for-agent
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A long message turned into a file is named in words, not by a file name with an id

**Why**: A message over the size limit is turned into an attachment and the conversation shows `message-1aacdd2b-….txt`. Brian's ruling: no raw id on a surface a person reads.

**What**: The row says in words that the message was long and was sent as a file, with its first line or its size, and a press to read it. The file may keep its name on disk.

**How it is proved**: A test sends a message over the limit and reads the row.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK-REPORT.md`, finding 12, shot `51-two-panes-narrow-1100-light.png`.

## Comments
2026-11-29: filed from the first look by eye at the canvas line on a scratch daemon.

ID: AFTER-53
Status: done
Landed: b36862b105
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
2026-11-29: built on brian/night-reads for a Tendy's ask through Tend (messages.ask): its row, running and done, reads "Asked you: <first question>" with no raw input (apps/app/src/transcript/rows.tsx, askedOf and Asked). Not built: a program's own ask tool (Claude Code's AskUserQuestion, a stand-in's ask_user) reaches the page as tool "command", because the daemon's assembler names every non-Tend tool "command" (apps/daemon/src/turns/assembler.ts toolNamed) and the translators keep only a command line; recognising it needs the program's tool name on the row (a field such as programTool on the tool row and open item, sent by the daemon's assembler from the translators' item), which the brief kept out of this branch.
2026-11-29: review fixes on brian/night-reads: a program's own ask tool now reads as the same row. Claude Code's translator marks AskUserQuestion as an asked item (packages/programs ItemKind gains asked), the daemon's assembler names the tool row by that kind as it already does for message and thinking, and rows.tsx reads tool "asked" as it reads messages.ask: "Asked you: <first question>", running and done, with no raw input and no command running. Left: real Pi has no ask tool of its own to mark (the stand-in's ask_user stays a command row), and Codex asks come over rpc, not as items.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: b36862b105.

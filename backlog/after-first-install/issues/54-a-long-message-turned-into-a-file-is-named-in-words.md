ID: AFTER-54
Status: done
Landed: 904941bed4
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
2026-11-29: not built on brian/night-reads, stopped: the page cannot offer a press that reads the file. The person row (packages/protocol/src/transcript.ts, kind "person") carries each file only as FileFacts {name, mimeType, sizeBytes}, with no id, and files.read reads only files a Tendy gave, by GiveId. It needs, sent by the daemon's transcript for the person row, which of its files carries the long message (a field such as longMessage: { file: FileId, firstLine: string } on the person row, since the words hold the first line only inside a 600-character preview) and a procedure the page may call to read a file the person sent by that id.
2026-11-29: built on brian/night-reads, without the press: longMessageOf in packages/protocol/src/long-message.ts, beside longMessageFile, reads back the notice that module writes, and the person's row reads "Your message was long, so it was sent as a file. It begins:" with the first line, only when that line ends inside the 600-character preview the row holds (else the first sentence alone), and no longer shows the file's name. Left, and why the ticket stays open: a press, with a glyph, that reads the sent file. It needs the file's id on the person's row (FileFacts carries only name, mimeType and sizeBytes) and a procedure the page may call to read a file the person sent; files.read reads only files a Tendy gave.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 904941bed4; the "read it" press was never built, and is dropped unless he asks for it.

# A session's files follow the state document

Date: 2026-10-09

## Decision

Some of what a session keeps is too large or too numerous for the state
document: each closed board, and each turn the person sent through Tend.
These live as files beside the document, under the state directory, one
directory per kind and per session (`closed-boards/<session>/<board>.json`,
`sent-turns/<session>/<key>.json`). One module, `state/session-files.ts`,
owns their layout, their reading and their removal.

A session file lives exactly while the document names it.

1. **Keeping is part of the write.** A state change returns the document
   and the files it keeps (`StateWriter.change` → `{ document, keeps }`).
   The writer writes those files before it commits the document. When the
   commit fails, it takes them back; when the commit's outcome is
   uncertain, it leaves them, so a document that did land still finds them
   after the restart.
2. **Forgetting is derived, never asked for.** After a commit lands, the
   writer compares the document before and after: a session that is gone
   loses every file it had, and a closed board the session stops naming
   loses its file. No feature removes a session file by hand — deleting a
   session, restoring a closed board or deleting it from history needs no
   cleanup of its own.
3. **A start sweeps by the same rule.** Opening the state removes every
   file the document does not name, which also settles a removal that
   failed or a crash between the commit and the removal.

A kind of file says what the document names of it: a closed board is named
by its session's `archivedBoards`; a sent turn by its session alone, so it
lives as long as its conversation.

## Sent turns

A sent turn holds the parts the person sent — their words, Tend's blocks,
the Board snapshot reference and the attached files — keyed by the
fingerprint of the message the agent was given (`sentTurnKey`). The key is
computable both when the turn is sent and when the agent's record of it is
read back (`recordedTurnKey` takes the transport's attachment manifest off
first), so the daemon needs no id from the agent program. Every row the
daemon serves for that message, live, after a restart and at rest, carries
the turn; a row with none (a message recorded before this change, a
message from automation) renders from its text, the only remaining use of
`recordedTurnOf`.

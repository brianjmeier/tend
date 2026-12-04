ID: AFTER-229
Status: done
Landed: c078aee5d9
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy compacts its own conversation, with a note of what to keep

**Why**

The owner, 2 Dec: "we had a tool to allow agents to compact themselves
and also to autocompact on a context threshold, did we port those?"
The agent's own compaction was not ported: on main only the person
compacts a Tendy, at once or not at all, with no note. The old app
never compacted at a percent: its percent was a floor that skipped a
compaction, and each program's own automatic compaction was, and is,
the threshold.

**What**

An agent asks for its own conversation to be compacted and says what
it needs afterwards. The compaction runs when its turn ends, before
held mail, and the note comes back to it.

**How**

`tendy.compact` with one required field, keep, for the caller's own
conversation only. The call arms the compaction; the armed ask is
kept on the Tendy's record so it lasts through a restart or a move to
another program. The note goes to the program where the program takes
one (Claude Code, Pi) and comes back in Tend's carry-on message on
every program. Not built unless the owner asks: Tend acting on a
percent of the context.

**How it is proved**

Tests on the daemon's bench and the composed daemon (armed, replaced,
kept through a restart, ahead of held mail, a failed compaction said);
a contract row on every program's stand-in; the tool's words tried on
a weak model in three made-up situations.

- 2 Dec (FD-R441): built on `brian/self-compact`, eleven commits, not
  landed: landing waits on the owner (FD-R445). Owed by hand: a real
  Claude Code and a real Pi taking the note.
- 2 Dec, 16:00 (FD-R452): landed on main through c078aee5d9, joined with three other lanes on one green landing suite; pushed by the owner.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: c078aee5d9.

ID: AFTER-216
Status: doing
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A forked Tendy shows the conversation it was forked from

**Why**

The owner, 2 Dec, after a Gardener forked two builders from a planning
conversation: "i dont think garden fork is working, check the currnet
garden I'm on and its workers with computer use. I can't see history",
then "or is working but not visible?". It is working and not visible.
Each builder's first words from Tend are the forked ones ("Everything
above this message was ...'s conversation"), which code sends only when
the program really launched as a fork, and each builder acted on the
plan without it being in its brief. But the window draws a Tendy's
conversation from that Tendy's own record, which begins at the fork, so
"everything above this message" is nothing on screen. A person cannot
tell a fork from a fresh start, and cannot read what the fork knows.

**What**

- A forked Tendy's conversation shows, above its first message, the
  starter's conversation up to the moment of the fork, read from the
  starter's record (not copied), marked as the starter's.
- The fork's first message from Tend reads true on screen: what it calls
  "above" is there.
- A Tendy that was meant to fork and started fresh says so where the
  person looks (it already says so in words: keep that).
- An ended or archived starter still shows; if its record cannot be
  read, one line says so.

**How**

Map first: how the window reads a Tendy's conversation, what the fork
keeps about its starter (`forked` part in `tendies/forks.ts`, removed
once the first words are delivered), and where the fork point can be
kept. The same read must serve the page and a Tendy's tool, with only
the actor differing.

**How it is proved**

A fake garden: Fern talks three turns, forks Moss; Moss's conversation
reads Fern's three turns, marked as Fern's, then the forked words, then
Moss's own. Fern's later turns do not appear in Moss. A fresh start
shows none. Pictures at 1440 light and dark and 390 touch.

- 2 Dec, 09:26: seen on his screen with computer use, filed, a builder
  started.

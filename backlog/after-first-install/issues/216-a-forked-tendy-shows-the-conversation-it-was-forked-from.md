ID: AFTER-216
Status: done
Landed: 84a3eed6b2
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
- 2 Dec, 10:22 (FD-R420): on main. A fork keeps whom it was forked from and the row where the fork was taken; the starter's part is read from the starter's record a page at a time and drawn quieter above the fork's first message, with one line at the join ("Forked from Fern at 11:00 AM", the name a press); a chain shows each join; an ended fork shows it too; a Tendy reads the same turns through `garden.forkedFrom`. Owed: a look in the installed window on a real fork, which needs the install of the build that carries it. Known: in a chain the first join's line starts a few pixels right of the others; a daemon older than the app shows nothing above.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 84a3eed6b2.

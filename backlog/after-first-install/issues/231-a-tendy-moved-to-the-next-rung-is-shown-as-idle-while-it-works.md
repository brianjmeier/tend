ID: AFTER-231
Status: done
Landed: c078aee5d9
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy moved to the next rung is shown as Idle while it works

**Why**

The owner, 2 Dec, of a Tendy in the installed app: "the status is
broken, [a Tendy] is not idle". Its account had just hit a spend
limit and its ladder had moved it to another program.

**What**

From a refused turn until the moved or retried turn starts, the Tendy
reads as working everywhere it is listed: its row in the sidebar, its
card on the board above, Home.

**How**

The routing already knows a turn is owed; the roster's state never
read it. The roster now answers working for a Tendy that is owed a
turn and that nothing holds; held still wins. The routing tells the
page when an owed turn starts and ends.

**How it is proved**

A test on the composed daemon with a two-rung ladder: the first turn
is refused as spent, the second rung's launch is held, and the state
the page is told reads working, not idle.

- 2 Dec (FD-R443): reproduced and fixed on `brian/state-shown`, two
  commits, not landed: landing waits on the owner (FD-R445). Limits:
  nothing says the Tendy is being moved; not seen on a real link.
- 2 Dec, 16:00 (FD-R452): landed on main through c078aee5d9, joined with three other lanes on one green landing suite; pushed by the owner.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: c078aee5d9.

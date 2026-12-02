ID: AFTER-204
Status: done
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A machine whose Home moved away never offers to place a second Home

**Why**

Found on 2 Dec while mapping the empty window (AFTER-198), after the
owner said his Home had moved to his other machine. A machine that gave
Home up keeps no record of where it went: until the other machine's
listing arrives (after a start, a sleep, a link that is down), the
window shows the first run's "Where should Home run?" and offers to
start a Home here. A press there would make a second Home.

**What**

- A machine that once held Home, or that placed Home on another
  machine, remembers that and where.
- Until it hears from that machine the window says Home has not been
  heard from yet, naming the machine as the person reads it, and offers
  nothing that could place a Home.
- A record written before this change, which names no machine, still
  means Home was moved from here: the same words without a machine's
  name, never the first run.

**How**

The kept record of a dropped Home gains the machine it went to
(`apps/daemon/src/tendies/home-rule.ts`, the kept homes in
`apps/daemon/src/tendies/index.ts`); placing Home elsewhere records it
too; the window's data carries it, and `homeKnownOf`
(`packages/view/src/set-up.ts`) answers "not heard yet". Required
unions, no optional field.

**How it is proved**

On two daemons: Home moved to the second, the link stalled, and the
first's window data says Home is away on the second, never unplaced.
In the window: the words, and no press that starts a Home. An older
record reads as moved with no name. Pictures at 1440 light and dark
and 390 with touch.

- 2 Dec, 07:55: on main at e3b8e01d61.

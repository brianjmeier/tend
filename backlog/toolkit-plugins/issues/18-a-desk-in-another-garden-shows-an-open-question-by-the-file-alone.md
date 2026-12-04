ID: PLUG-18
Status: ready-for-agent
Type: feature
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A desk in another garden shows a ticket with an open question by its file alone

**Why**: Upkeep reads `tend.openAsks()`, which gives the open asks of the Tendy the code acts as. So "Waits on your answer" shows only on the desk of the garden whose Tendy asked. A desk drawn in another garden shows that ticket by its Status line, and a second Tendy in the role is handed the ticket and may ask about it again. Found by the independent review of the keeper slice on 3 Dec and accepted for now, since he sets up one keeper.

**What**: a toolkit's code can learn that an open ask with a given key exists among the asks of the Tendies that hold the toolkit's role, without reading anything of the ask.

**How**: a general read beside `tend.openAsks()`, decided by one function for the fake garden and the daemon; Upkeep's `asked.ts` then answers the same on every desk, and `upkeep.ask` refuses a second question about a ticket whoever asked the first.

**How it is proved**: on the daemon's bench: one Tendy in the role asks; the desk of another garden shows the ticket under Waits on you, and a second Tendy in the role is refused a second question.

- 3 Dec, 05:54 (FD-R518): filed, not built.

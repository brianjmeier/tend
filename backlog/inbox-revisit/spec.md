# Inbox revisit

Brian, 2026-09-23: "There's no inbox on main btw, remove it completely and
create a ticket to revisit the idea."

Tend has no Inbox. The native page left the shell on 2026-09-13 (`0830cbb9`,
PR #173). On 2026-09-23 the concept was removed from the backlog: tickets that
assumed an Inbox were rewritten so each request or failure is shown where it
happens (see [decisions.md](../decisions.md), 2026-09-23). This feature holds
one research ticket, so the idea is not lost. It records what the Inbox was,
the problems it tried to solve that still exist, and the questions Brian would
need to answer to bring it back.

The daemon, SDK and protocol code the Inbox left on main is not tracked here.
It is residue, and a separate code PR removes it. The revisit ticket does not
block that PR.

## Tickets

- [IR-01 — Revisit: a place for what needs you (an Inbox)](issues/01-a-place-for-what-needs-you.md)

# UPK-516 — A trouble reported again after its ticket was done reaches the keeper

ID: UPK-516
Status: ready-for-agent
Type: feature
Created: 2026-12-03
Project: upkeep
Blocked by: UPK-511

## Why

A trouble linked to a done ticket shows as closed by it, and stays so however often it is reported again: its row counts the reports and nobody is handed it. A report from a build that already holds the fix means the fix did not work; a report from an older build means nothing. Code cannot tell the two apart until a build records the commit it was made from (UPK-511). The keeper can already link such a trouble to a new ticket, once it notices.

## What

`upkeep.next` hands a trouble whose ticket is done when a report of it comes from a build that holds the commit that landed the ticket. It says so, and the keeper links it to a new ticket.

## How it is proved

On the daemon's bench: a ticket lands; a report from a build without the commit changes nothing; a report from a build with it is handed to the keeper once.

## Comments

- 3 Dec, 05:54 (FD-R518): filed, not built.
- 3 Dec, 18:10 (FD-R544): UPK-511 is on main, so this is no longer blocked. A daemon's build commit is read as `tend.builtFrom`; a report does not carry it yet, and that is this ticket's first piece.

# UPK-516 — A trouble reported again after its ticket was done reaches the keeper

ID: UPK-516
Status: done
Landed: 3caa49bde9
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
- 3 Dec (UPK-516 build): a filing keeps the commit its reporter's build was made from, and the commits of a trouble's kept filings cross machines with it; a shelf and a last read kept in the shapes before are read. `upkeep.next` asks git in the keeper's checkout, once per build reported from, whether that build holds the done ticket's `Landed:` commit, reusing the backlog's own question, and hands the trouble as reported again until the keeper links it elsewhere. Nothing new is kept: "once" is the role's listener waking the keeper once per mark of the trouble and the ticket. What counts is a filing from a build that holds the commit that landed the ticket, so no time is compared. A dropped (wontfix) ticket has no `Landed:` and is never handed again.
- 3 Dec (UPK-516 round 2, from the independent review): a build another machine names is read with `parseCommitId`, so `HEAD` or `:/words` is an unknown build that hands nothing and never reaches git; one `cat-file` asks about all the landed commits at a call, then one `log` per build. The README says that the item stops being handed once the fixed build's filing falls out of its machine's last 10, and that a look where git could not answer can bring a second letter.
- 3 Dec, 19:28 (FD-R545): on main as 3caa49bde9, read by an independent reviewer first. A filing keeps the commit of its reporter's build; `upkeep.next` hands the keeper a trouble as reported again when a filing comes from a build that holds the commit that landed its ticket, and the keeper is mailed once for it. The review changed two things: a build commit arriving from another machine is parsed as a commit or reads as an unknown build (as plain text, `HEAD` read as "holds the fix"), and git is asked once about the landed commits whatever the number of builds. Two limits are written under "Know before you rely on it". Nothing that ships changed, so no build was made.

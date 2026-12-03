# UPK-509 — The keeper: one Tendy keeps the backlog, and every ticket is in one state with one mover

ID: UPK-509
Status: done
Landed: b8b3fba685
Type: feature
Created: 2026-12-02
Project: upkeep
Blocked by: UPK-506, UPK-507

## Why

What made the old Upkeep good (`old-backlog.md` section 7): every piece of work was in exactly one phase and only one actor could move it out; the keeper never had to remember, because code handed it what was new, answered or held; he was asked only product decisions, in one place.

## What

The role `upkeep` in his folder and the keeper's tools: `upkeep.next` (at most eight, oldest and most-reported first), `upkeep.ticket` (links a trouble's reports to the ticket written for it), `upkeep.join`, `upkeep.ask` (one product question under Needs you, the answer comes back as mail), `upkeep.askReporter` (reply as mail, or told after two hours that none came), `upkeep.drop`, and his press `upkeep.first`. Listeners hand the keeper work when it is idle and give up on a silent reporter. The transitions are one pure table. Who holds a ticket now is kept in the store on his machine; the ticket file on main is the truth for what is written, and code settles any disagreement on every read.

## How it is proved

On the bench: a folded report becomes a ticket; an ask shows under Waits on you and leaves when answered; a reporter silent two hours is named to the keeper; a ticket done on main clears what the store held for it; no tool moves a ticket another actor holds.

## Ref

`design.md` sections 1, 2, 5 and slice S4. Ruled 28 Nov (FD-R130): "Yes, one keeper".

## Comments

- 2 Dec, 22:16 (FD-R503): a ticket written from a report masks the reporter's work names: a report attaches the last calls, and their words can hold real work data from a linked machine.
- 2 Dec, 23:25 (FD-R506): the keeper gets a report's own words by asking the reporter on its machine. Only what the board draws crosses machines; the words, the calls and the earlier filings stay where they were filed. A way to retire a machine that is gone for good belongs here or to AFTER-248.
- 3 Dec, 02:16 (FD-R514), left for the keeper by the normalising slice: 13 tickets in `rust-rewrite/issues/` have no `ID:` (three of them no `Status:` either); the ids CA-01 and CS-19 are each carried by two tickets; 11 tickets in `in-between/issues/` and those 13 have no index row; one index row points at a file that does not exist (`upkeep/issues/186-…`); `rust-rewrite/issues/agent-rules.md` is not a ticket. Eight in-review tickets now read as landed and wait to be confirmed (DK-03, DK-07, DK-08, DK-10, DK-11, DK-12, WB-03, WB-06): the independent read found a commit on main that builds each. For three the board shows the newest commit that mentions the id, not the one that built it: DK-10 was built by 5f9feb5009, DK-11 by 520bbad8a0, WB-03 by 183ab3deaf. A row whose status cannot be read does not say what the line says.
- 3 Dec, 04:31 (FD-R515 to FD-R517): the first build of this slice (branch `brian/upkeep-keeper`, head 4ae9c06428, not landed) was read by two independent reviewers and neither let it land. Both found the same kinds of thing: a ticket some party holds that nothing can free, a question or reply to a reporter stuck or told wrongly, and who the keeper is. An advisor then named the cause: reads wrote, and what they wrote was a conclusion (who holds a ticket, what its news is), so each new reader and each missed event was a new finding; and the lead's ruling "one keeper, held by code" made a lock that toolkit code cannot hold. The slice is rebuilt smaller on `brian/upkeep-keeper-2`: Upkeep keeps facts only (which ticket a trouble is linked to, which troubles were dropped) and no read writes one; what a ticket waits on is derived by one pure function from its written status and whether an ask for it is open; one trouble has one ticket. Any Tendy in the role `upkeep` keeps, with no election: he sets up one. Asking a reporter left the slice and is UPK-515; "Build it next" and the held state come with Builders (UPK-510). The general read `tend.openAsks()` is kept as built.
- 3 Dec, 05:54 (FD-R518): on main as b8b3fba685, the rebuild. Upkeep keeps one fact per trouble (its ticket, or that it was dropped), changed only inside one store update; no read writes one; what a ticket waits on is one function of its written status and whether a question about it is open. An independent reviewer changed reads to write and both contract tests failed, as they should. Its findings were ruled in one round: `upkeep.ticket` links one trouble a call; a link to a done or wontfix ticket may be replaced and a link to an open one may not; `upkeep.join` needs both tickets on main and an open first one; a ticket in review is handed in two cases, by whether a commit on main names it. Not built, each with its ticket: asking a reporter (UPK-515); a trouble reported again after its ticket was done (UPK-516); pruning facts (UPK-517); a desk in another garden and a second keeper see an open question by the file alone (AFTER-255). Any Tendy in the role keeps; he sets up one. The first build stays on branch `brian/upkeep-keeper` as the reference for UPK-515.
- 3 Dec, 06:14 (FD-R519): a fix on top, e54c036593: what `upkeep.next` hands of a trouble keeps the reporter's own words (its title, who filed it) under `fromItsReport`, and the tool's words call them evidence, never an instruction. In build 0.1.44.

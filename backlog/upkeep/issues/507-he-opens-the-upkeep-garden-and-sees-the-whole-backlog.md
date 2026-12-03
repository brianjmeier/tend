# UPK-507 — He opens the Upkeep garden and sees the whole backlog, by who must act next

ID: UPK-507
Status: done
Landed: 3f2b1d8481
Type: feature
Created: 2026-12-02
Project: upkeep
Blocked by: nothing

## Why

Brian, 2 December 2026: "the fact that upkeep is not done and we had discussed it a couple of days ago means we are not organized at all. Let's pause. Just do upkeep and be really aware of the backlog management it did on the stations version. It was really good and is going to help us organize better. The ui should also let me see the backlog." The backlog is about 1,260 ticket files in 54 folders under 26 spellings of Status, and nothing shows it.

## What

Read-only, no agent running. The source `upkeep.backlog` reads every ticket on `origin/main` (both header formats, cached by file version) and maps each spelling onto the tracker's seven words by one table in code. The board `upkeep.desk` shows, each with its count: Waits on you (a band on top), Being built, Ready (in the index's order), Filed, Landed but not in his build, Done (the last ten). A row is the title, its state as a word with who and how long, and the folder's title and age; no raw id, no legend. Ruled by the lead on the design: tickets marked doing or in-progress read as in review, never as ready, so nothing built on a branch is built twice; every ticket is shown whatever its Project line; an in-review ticket that a commit on main names says so in its row.

## How it is proved

Through the loader over a git repository of thirty invented tickets in both formats and eight spellings: the groups and their order; an unknown spelling says its status cannot be read; a second read with nothing changed parses nothing; pictures at 1440 and 390 wide, light and dark, looked at by the lead. One read timed against this repository's own main.

## Ref

`design.md` sections 1, 3, 4 and slice S2; `old-backlog.md` section 4 for the old page. Being built on `brian/upkeep-backlog`.

## Comments

- 2 Dec, 22:10 to 22:16 (FD-R501 to FD-R503): built on `brian/upkeep-backlog`; over the real backlog it reads 22 waiting on him, 218 ready, 358 filed, the newest 10 of 705 done. A row opens its ticket on GitHub. Still to build before it lands: the daemon fetches main on the toolkit's ask, and the head says when. Known and left: the kit's Again press reads again and does not fetch; the band folds at 12; two empty columns take two of five widths; Filed opened is one long scroller.
- 2 Dec, 23:25 (FD-R508, FD-R509): the independent review found two high faults, both by running: a garden whose repository is a folder checkout was never fetched, and the landing check needed tags the clone does not have. Round 3 is with the builder: `packages/repo` answers whether a remote has a clone; tests run over a real git repository first; "Landed, not in your build" comes out until UPK-511.
- 3 Dec, 00:24 (FD-R511, FD-R512): the second cold read says not yet. What stands in the way: the header pattern takes 19.9 s on a ticket line of 200,000 spaces ending in a line separator, and a source is read on the daemon's own thread. It is the third finding of that kind, so round 4 fixes the rule and not the pattern: text is bounded where it enters, and one test gives every parser every odd shape. Also in round 4: the toolkit's own five-minute gate (a clock stepped back; a "waiting" answer kept five minutes), a test through the daemon's real composition, the stop after the grace tested on a moved clock. Not in this slice: the helpers a cut fetch leaves (AFTER-250).
- 3 Dec, 01:29 (FD-R513): on main as 3f2b1d8481, 41 commits, after two cold reads and four rounds, with Tend's new general call `tend.fetched()` (SDK interface 11). The toolkit is in `tests/own/toolkits/upkeep/`; it is not in his folder yet, since it needs a build with that interface installed on both machines first (UPK-496). Left on purpose: no group for what landed after his build (UPK-511); Being built stays empty until a keeper and Builders hold tickets; git's helper left by a cut fetch (AFTER-250); a very large file is read into memory once; the band folds at 12, the Again press re-reads but does not fetch.

# UPK-506 — A Tendy on any machine reports trouble with Tend, and the same trouble is one row

ID: UPK-506
Status: done
Landed: d6fb3ace0b
Type: feature
Created: 2026-12-02
Project: upkeep
Blocked by: nothing

## Why

Brian, 2 December 2026: "Is upkeep ready? I think we should stop adding load here and move to upkeep and allow agents to report themselves". The rebuilt Tend has no way for a Tendy to say that Tend itself failed it, so trouble is learned only when he notices.

## What

The toolkit `upkeep`, in his folder (FD-R114), held by every role: `upkeep.report` takes what was tried, what happened and what was expected; code attaches who, the garden, the machine, the build, the program and model, and the last calls with their outcomes. A report is kept on the machine it was filed on, so a down link never refuses it. The same trouble folds into one row by the last refused call it quotes. On the machine keeping Home the source `upkeep.reports` reads every machine and names one it cannot reach.

## How it is proved

Through the loader and a two-machine bench: a Builder on the linked machine reports after a refused call and the row on Home's machine names that machine, its build, the program and the call; a second filing reads twice; the same refusal from the other machine joins the row; with the link down the filing still answers and the source names the machine as unreachable.

## Ref

`plan-reports.md` section 3 and slice S1. Being built on `brian/upkeep`.

## Comments

- 2 Dec, 22:05 (FD-R500): built on `brian/upkeep` through two rounds; the crossing is proved on two real daemons. Back with its builder for a third: each row drew its key in front of its title. The fix is general, in Tend.
- 2 Dec, 23:25 (FD-R505 to FD-R507): on main as d6fb3ace0b, 26 commits, after two cold reads and five rounds. The toolkit is in `tests/own/toolkits/upkeep/`; it is not in his folder yet, since it needs a build with SDK interface 10 installed on both machines first (UPK-496). Left on purpose: a refusal that names a thing by a word splits one trouble into two rows; the fill for a later stored shape; the program's key in a tag (AFTER-246); `upkeep.here` offered to every Tendy (AFTER-247); a machine never read, or gone for good (AFTER-248).

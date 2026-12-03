# UPK-508 — One commit rewrites every Status line to the tracker's seven words

ID: UPK-508
Status: done
Landed: 7dbfff2767
Type: task
Created: 2026-12-02
Project: upkeep
Blocked by: UPK-507

## Why

26 spellings of Status and about 130 ticket files with no row in the index make every reader guess. The late audit: "The tracker has two vocabularies."

## What

A script applies the same table the board reads by: each `Status:` line becomes one of needs-triage, needs-info, ready-for-agent, ready-for-human, in-review, done, wontfix; words in brackets are kept on a `Status was:` line; a missing index row is added. One commit, reviewed like a Builder's. After it the table holds only the seven words and the source names anything else. `docs/agents/triage-labels.md` and `issue-tracker.md` are brought level in the same commit (the seven words, the `Project:` and `Landed:` lines).

## How it is proved

The script run on a copy of the backlog changes only Status lines, added `Status was:` lines and index rows; run twice it changes nothing the second time; the board's counts before and after are equal.

## Ref

`design.md` section 3. Lean taken, his to overrule: the commit is made (FD-R498).

## Comments

- 2 Dec, 22:16 (FD-R503): from the board over the real backlog: about 80 tickets have no `Created:` line (take the day of the file's first commit), two titles carry a ticket id in their own text, and `agent-rules.md` in an issues folder is not a ticket.
- 3 Dec, 00:24: counted over main by the second review: 1,309 tickets; 13 without an id, 3 without a status, 90 without `Created:`; the ids CA-01 and CS-19 are each carried by two tickets; one file in an `issues/` folder is not a ticket (`rust-rewrite/issues/agent-rules.md`).
- 3 Dec, 02:16 (FD-R514): on main as 7dbfff2767 after an independent read that found nothing in the way. 140 of 1,313 tickets had their line rewritten, each keeping what it said on a `Status was:` line; 161 tickets gained an index row; 87 gained the day of their file's first commit. The table in code holds only the seven words. The one-off script was not kept in the repository. In the commit after it the index rows whose last column disagreed with their ticket were brought level by a script, the file being the truth.

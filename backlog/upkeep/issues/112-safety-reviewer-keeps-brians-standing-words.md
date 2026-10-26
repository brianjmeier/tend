# UPK-112 — A fresh Safety reviewer is handed Brian's standing words in the conversation it gates

ID: UPK-112
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-178. Brian told the PRs lead to "rebase what the herald flags". Safety allowed seven herald-flagged rebases on that line, then refused #3580 and #4033 with "No Brian line in your conversation asks for a rebase". A check only sends the reviewer the rows it has not seen (`brief.ts` `deltaOf`). A reviewer replaced after a turn with no verdict, one started because the old one could not be revived, or one whose program compacted started from the preamble and the check words alone. Brian's earlier lines were never in front of it.

## What

- `standingWords` (`brief.ts`) renders the gated conversation's Brian lines over the whole transcript (`brianLinesOf`, read across `maxPages` pages), cut to the budget newest first by `shownLines`, each after the agent line it answered, as `questionPrompt` renders them.
- The reviewer takes a required `standing(caller)` option. Every start (first start, replacement after a no-verdict turn, fresh start after a failed revive, limit replacement) carries the words after the preamble. A prompt to a running or revived reviewer repeats them only when they differ from what that reviewer last saw. A reviewer re-briefed after a rebuild always gets them. When they cannot be read, the check still goes through and the failure is reported.
- The preamble says a standing order Brian gave in this conversation covers every later case it names until he takes it back, is quoted as the reason, and is not voided by a typo.

## Comments

- Commit: see the commit that carries this ticket.
- Tests: `reviewer.test.ts` ("Brian's standing words": start, changed-only repeats, revived reviewer, failed revive, unreadable words; the replacement after a no-verdict turn), `brief.test.ts` (rendering with the agent question, newest within budget, empty, the preamble sentence), `tend.station.test.ts` (a reviewer started for a check gets the standing words from the transcript).

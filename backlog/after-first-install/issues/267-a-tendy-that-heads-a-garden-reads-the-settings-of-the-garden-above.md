ID: AFTER-267
Status: needs-info
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy that heads a garden reads the settings of the garden above, not its own

**Why**: Found by the sweep of AFTER-262, 3 Dec. That bug was one case of a wider rule in the daemon: when a toolkit reads a setting, a list setting or the fetched repository, it reads at the garden the calling Tendy stands in, the one above it, never the one it heads. So what Brian chooses on a garden's own board holds for every Tendy inside that garden and not for the Tendy that heads it. An example the sweep names: a switch of his Reviewers toolkit set on a garden for reviews is read by that garden's Gardener at Home. And `tend.fetched()` called by a garden's head fetches the repository of the garden above, or none, never its own garden's.

**What**: Brian rules which garden's settings hold for the Tendy that heads a garden. Then one rule, in one place, for `setting`, `items` and `fetched`, the same on the fake garden and the daemon, held by the shared contract.

**How**: The three reads are `apps/daemon/src/runtime/index.ts:625`, `:636`, `:637`, all at `tend.caller.garden`, which is `standsIn` (`packages/tend/src/ports.ts:47`). Two ways:

- **Its own garden first (the lead's lean).** Every Tendy reads at its own id, and a setting not chosen there follows the gardens above as it does today. What he sets on a garden's board then holds for its head too, which is what the board shows him. To check before building: which settings are read at the standing garden on purpose (the models a Tendy runs on are, `standing` in `apps/daemon/src/compose.ts:377`), so that the rule changes only what a toolkit reads.
- **As it is, and said.** A head is governed by the garden above; the board of a garden says its choices are for the Tendies inside it. Then the two readers left in his folder must stop reading the repository as a setting: `tests/own/toolkits/reviewers/index.ts:109` (the same shape as AFTER-262) and `tests/own/toolkits/upkeep/backlog.ts:293`.

Either way those two readers and `tend.fetched()` get a test with a caller that heads a garden with its own repository. AFTER-262 added a contract rule that states today's answer ("the one above for the Tendy heading it"); the first way turns that rule round. Also from the same builder: `pr.startReviewer` now asks `tend.repositories()`, which lists the machine's clones as well, so a clone list that cannot be read refuses the start as unreachable though the garden's repository is known; a narrower read of only what the garden works in would end that, and was left out as not worth a new piece of the SDK for a rare fault. And no helper builds a possessive: "Reviewers's board" in `packages/tend/src/repository.ts:40`, `:41`, `:46`.

**How it is proved**: Contract tests on the fake garden and the bench, a Tendy heading a garden with its own repository and a setting chosen on its own board: what `setting`, `items` and `fetched` answer for it and for a Tendy inside it, as ruled.

- 3 Dec, 11:00: filed from the sweep in `reviewer-repo-REPORT.md` in the lead's side folder. Waits on Brian: which of the two ways.

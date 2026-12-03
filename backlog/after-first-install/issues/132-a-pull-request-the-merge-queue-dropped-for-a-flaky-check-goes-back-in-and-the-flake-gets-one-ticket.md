ID: AFTER-132
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A pull request the merge queue dropped for a flaky check goes back in, and the flake gets one ticket

**Why**: The old app did this and the new Tend does not (FD-R287): a gap by the port rule. When the merge queue dropped one of his pull requests for a check that fails some of the time, the old app judged it, filed a ticket for the flake, started its fix and put the pull request back, with no press of his. The merge queue is the clean place to catch a flake: its end-to-end tests run on a seeded database, so the same code failing and then passing is the test's fault and not the data's.

**What**:

1. Tend sees that the merge queue dropped a pull request: GitHub's removal event, not one a person made, and later than the head commit so a new push clears it.
2. Flaky or real is decided by code where the evidence allows it: a check that failed and then passed on the same commit, on a rerun of the failed run or on a second queueing with the same head, is flaky. A model is asked only when the evidence does not settle it (the check never ran again; it fails on the base branch too), with the old brief's four questions.
3. A flaky check gets one ticket per test, not one per pull request: `tickets.file` with a key made from the repository, the check and the test, so a second pull request dropped by the same test adds a sighting to the ticket already there. The old app filed one per pull request and ejection.
4. The pull request goes back in the queue once the ticket is filed, without waiting for the fix. A real failure rebases and goes back when its checks are green; a rebase refused for conflicts is fix work.
5. The fix of the flake starts on its own up to a limit he sets (tickets a day that start a build); past it the ticket waits and says so. The old app had no limit.

**Where it fits** (ruled 30 Nov, FD-R289: "this!" on the split): Tend's own toolkits read the ejection and whether the check failed then passed on the same commit (`toolkits/github`), and hold the way back in the queue and the rebase on a real failure (`toolkits/pr`, a Fixer's own loop): points 1 and 4, and the fact under point 2. The flow from a flake to a ticket to a build is a toolkit in his own setup, built on those and on `tickets.file`: asking a model when the fact does not settle it, the one ticket per test, starting the fix and the day's limit (the rest of point 2, points 3 and 5). By FD-R18 his flows are not core.

**How it is proved**: On the pretend GitHub: a pull request removed from the queue by a person owes nothing; one removed by a failed check that passed on a rerun of the same commit is called flaky with no model asked, a ticket is filed and auto merge is turned on; a second pull request dropped by the same test files no second ticket; a check that also fails on the base branch asks a model; a real failure rebases and goes back only when green; past the day's limit the ticket is filed and no build starts.

**Ref**: FD-R287. Old code on `origin/backup/main-before-gardens` under `examples/stations/brian/lib/pr-station/`: `facts.ts` (`dequeuedOf`), `policy.ts` (`ejected`, `judged`), `briefs.ts` (`verdictBrief`), `lanes.ts` (`verdictLane`, `flakeTicketOf`), `filings.ts`. Now: `toolkits/github/facts.ts` (`mergeQueueEntry`, no removal event read), `toolkits/tickets/index.ts` (`tickets.file`), `toolkits/pr/index.ts` (`listens`, `pr.owes`). The whole reading is in `flaky-READ.md` beside the worktrees.

## Comments

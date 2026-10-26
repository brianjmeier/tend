ID: IB-06
Status: needs-triage
Type: task
Created: 2026-10-25
Spec: [Between now and Tendy](https://claude.ai/artifact/9a8ViZGAEidmXMds6XpjLR)

# The station reads its posts' threads; a reviewer's question is an ask to Brian

**Why**: The herald watched each post's thread with `watchSlack` and juggled them under the five-monitor cap (`lib/worker-monitors.ts:84`): "exactly 3", then "drop old post watchers", then "check those threads by hand before each post". Reviewer questions reached Brian as mail to him from the herald.

**What**: The PRs station reads the thread of every post in its ledger that is less than a week old, on its tick. A reviewer's question becomes a recorded ask to Brian on the PR's row, quoting it, with the thread link; Brian answers in the thread. An approval or reply in the thread is shown on the row.

**How**: IB-01's read, called from the PRs tick with the ledger's thread list; one read per thread per interval, the interval from the rules file. "Is it a question" is the one judgment here: the words session of IB-04 can say so in its report on the next batch, or the row can show every reply and let Brian judge (choose in review). Recipient per IB-Q7.

**Ref**: dev-brian `herald-notes.md` ("Monitor budget", "Before EVERY post"); `examples/stations/brian/stations/workers/station.ts:1034-1037`; TP-01

**Now**: No watcher monitors, no hand checks of old threads.

**Toward Tendy**: Reviewer questions land in Attend like any other ask.

## Comments

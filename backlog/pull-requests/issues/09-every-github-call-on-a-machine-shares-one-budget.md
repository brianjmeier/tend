ID: PULL-09
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: pull-requests
Spec: [Pull requests](../spec.md)

# Every GitHub call on a machine shares one budget, a Tendy's own gh included

**Why**: GitHub allows 5,000 points an hour per sign-in; on 14 Sep running out of them stopped the whole loop. Before Gardens one service ran every GitHub command: one queue with at most four at once, the same read asked twice at once made once, a rate refusal resting every caller until the reset (five minutes, doubling to thirty, never past an hour), and every request recorded (queued, merged, started, finished, how long it waited) in a file per day. Today `toolkits/github/client.ts` keeps a budget of its own, resting on a 429 and on a spent 403, but only for calls made through that client: `toolkits/pr/writes.ts` runs `gh attach` itself, a Tendy's shell runs `gh` with the same sign-in, and nothing records what was spent or by whom. Brian picked it back on 4 Dec from the review of what Gardens lost.

**What**:

- One budget per GitHub sign-in on a machine, held by Tend. Every call through `toolkits/github`, every `gh` a toolkit runs and every `gh` a Tendy's shell runs reads it before going out, and records what GitHub answered (what remains, when it resets).
- When it is spent, every caller rests until the reset and is answered in the same words.
- The same read asked at once by two callers goes out once.
- What was spent, and by which Tendy or toolkit, can be read by a tool and is one line in Health.

**How**: The old code is on `origin/backup/main-before-gardens`: `examples/stations/brian/lib/github-service.ts`, `github-budget.ts`, `github-requests.ts` and `github-telemetry.ts`. The client's `budget` record becomes the machine's. Open, with a lean: how a Tendy's own `gh` reaches it. (a) Tend puts a `gh` first on a Tendy's PATH that asks the daemon before running the real one; (b) Safety counts the `gh` calls it lets through and refuses them while resting. Lean (a): Safety decides permissions, not budgets.

**How it is proved**: With the pretend GitHub and a fake clock: a 429 seen by one toolkit makes another rest until the reset; two equal reads at once make one request; a Tendy's `gh` while resting is answered with the rest's words and never reaches GitHub; the spend line names who spent what.

**Ref**: The review of 4 Dec of what the station app did that Gardens lost, "next in line".

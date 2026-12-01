ID: AFTER-178
Status: todo
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The seal bed's top document waits past 45 seconds in Home's Tendy

**Why**: On 1 Dec, on `brian/safety-quiet` (no change under `native/shell`), one run of `bun run test:seal` went red on the row "the top document finished its checks in time": "it had not finished after 45.0 s: it was 10.5 s into Home's Tendy". The next run was green. The row is the watchdog on the top document, which waits for every frame's checks to report; the step it names is Home's Tendy, not the kit's samples that AFTER-89 chased. A timing red is a defect of the bed or the app, never load (FD-R186).

**What**: 1. Find what the Home's Tendy step waits on that took more than 10 s (its usual time is in the bed's step summary) and what the steps before it took in that run. 2. Make that step wait on the fact it checks, with its own limit and its own red row. 3. The 45-second watchdog is not raised and no retry is added.

**How it is proved**: Ten runs back to back green with the step's time in the summary, and the step's new wait broken on purpose going red with a row that names it.

**Ref**: AFTER-89 (the bed names the step running when its watchdog fires); `safety-quiet-REPORT.md`, "Fix round".

## Comments
2026-12-01: filed from one red run on `brian/safety-quiet`; not looked into.

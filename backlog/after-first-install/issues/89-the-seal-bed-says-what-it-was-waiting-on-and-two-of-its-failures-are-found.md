ID: AFTER-89
Status: in-progress
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The seal bed says what it was waiting on, and two of its one-off failures are found

**Why**: On 29 Nov `bun run test:seal` failed once each in two ways that passed on the next run. One: the top page "had not finished after 45 seconds"; the row does not name the step that was running, and the bed never reports how long each step took, so nobody can tell what it waited on or how near the limit it runs. Two: `native/shell/tests/kept.rs`, "force quit at once: NOT kept": a new window did not find a note written 3 ms before the old one was killed. The first such failure looked into (AFTER-87) was a real defect in the app. A test that fails by timing is a defective test or a defect in the app, never load (FD-R186).

**What**: 1. The bed times each step and, when its watchdog fires, names the step that was running and how long each finished step took. 2. The cause of the 45-second failure is found and fixed where it lives. 3. The cause of the `kept` failure is found: if a note written just before a force quit can really be lost, that is the app's to fix or to say; if the check reads before the write can have landed, the check waits on what it reads. No limit is raised and no retry is added.

**How it is proved**: Many runs in a row green, each cause named with its evidence, and a fast test that fails without the fix where one can.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-sealbed-BUILD.md`; AFTER-87; the review of `brian/night-machines19`, lane answer f. FD-R186.

## Comments
2026-11-29: filed from two one-off failures seen by other lanes; started on `brian/night-sealbed` from main.
2026-11-30: built on `brian/night-sealbed`, tests only: the bed times each step, names the step running when its watchdog fires, and ends each run with every step's time; the `kept` check waits on what WebKit's storage holds. The 45-second failure did not come back in 64 passes (slowest page 36.2 s, usual 19 to 26 s); the one lead is the kit's samples step, once 11.8 s. To main after a seal run on tonight's main.

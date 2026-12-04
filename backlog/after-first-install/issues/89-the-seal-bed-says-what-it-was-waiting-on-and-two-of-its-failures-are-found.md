ID: AFTER-89
Status: done
Landed: 0976de3713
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
2026-11-30, 00:55: the 45 seconds came back on the rebased lane, and the bed's new row named it: "it was 18.8 s into the kit's samples", a step that usually takes 2 to 6 s; the words pages had taken 21.4 s before it. A green pass of the same run ended at 40.7 s, four seconds under the watchdog. A fixer is on it: every wait in the samples step gets a limit and its own red row, the cause of the 18.8 s is found, and the words pages wait on facts in place of fixed times. The watchdog is not raised. Target: under 25 s in ten runs back to back (FD-R211).
2026-11-30, 02:13: on main at `0976de3713`, five commits, tests only. The bed loads the app's two fonts before it measures, and each wait on a font has a 5-second limit and its own red row. The words pages wait on the frame's size, the pin and the size reports in place of fixed times, and run while the other frames settle: 19.5 s down to 13 s. A second flake was found and fixed: a fixed 300 ms that missed a size report now waits on the report. The watchdog stays at 45 s and no limit was raised. Top page: 16 to 23 s in three runs on main's head (12 passes, no red row), 27.5 s once in the fixer's twelve runs, against 23 to 27 s before with one pass at 45. Not proved: that the 18.8 seconds were the fonts; in the slow pass the fonts were loaded and one drawing call paused 4.9 s. What still holds the time: about 13 s of waits that only time can prove, stretched because a hidden window's timers fire late.
2026-11-30, 03:41: red once more at 02:57 in a whole suite, beside three other test loops: one row read a frame "a second later", and the top document looked for the frames' rows on a 100 ms timer that a hidden window delays by up to 1.1 s. Both are waits on the fact now (the ceiling and the press, each with a row that says which did not come; the message that carries the rows), on main at `583a9d4c49`, tests only. Each new wait was broken on purpose and went red. Four runs green, two with the app's tests beside them. Left as findings, nothing changed: the slowest frames wait on network refusals one after another, each with a cap of 1.5 to 2.5 s, so a starved network process can stretch them to 16 to 23 s; and two waits for an absence (1.5 s each) could wait on a visible twin plus 300 ms instead. `night-sealbed-REPORT.md`, "Again red, and its two waits".
2026-11-30, 03:54: the install does not run this bed: its log shows types, deps, the app's tests and the daemon's tests, and no more. The lead had landed the two waits believing the install would run it; that was wrong. Run alone on the release commit `127db840ff` right after: exit 0, no red row, the frames reporting 1.6 to 1.7 s in each pass, the layout pass 141 s against 220. Lean, not built: the install stays as it is (the bed adds about four minutes); whoever lands a change under `native/shell` runs the bed.

- 30 Nov, 09:36: on `brian/fb-composer` one run of `bun run test:seal` exited 1 with every row and every summary green, and the run after it exited 0. The builder called it load. It is a defect of the bed: an exit that no row accounts for. Not looked into yet.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 0976de3713; its leftover, an exit 1 with every row green, is carried into AFTER-224.

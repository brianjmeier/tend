ID: AFTER-81
Status: done
Status was: in-progress
Landed: e6490612cd
Type: task
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# No test takes longer than 2 seconds

**Why**: Brian, 29 Nov, after an install was not published because one test timed out and the lead blamed the machine's load: "I dont think we should blame tests timing out on the computer load. Tests should be inherently fast", then "if it timesout again I would just fix it. Tests are a big overhead of any change and it will be faster just ot fix it", then "make them all fast in that case. No test should take longer than 2s". Measured alone, that test took 4.9 s against a 5 s limit: it put 294 folders through the real bundler.

**What**: Every test in the repository takes under 2 s when its file is run alone. The wide part of a slow test moves to the fast seam that is already there, and a few real cases stay for what only the real thing proves. When all are fast, the rule is held in code: the suite's default limit is 2 s and no test or hook carries a raised limit. Tests that are slow by construction (a packed app, a native build, the real web view) are brought to Brian with their measured time and the ways to split or fake them.

**How it is proved**: The measured list before and after, each file run alone; the whole suite's time by group before and after; the default limit in code.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-fasttests-BUILD.md` and its report (the first test made fast, then the measured list by group).

## Comments
2026-11-29: ruled and started the same evening. The 294-case loader test is fast on `brian/night-fasttests`; the measured list is being made there. The lead's 30 s limit on main goes with it.
2026-11-29: the 294-case loader test is on main at 10 to 12 ms (was 4.6 to 4.9 s) and the 30 s limit is gone. Every one of the 760 test files was timed alone: 1025 s in all, of which `apps/daemon/src/compose.test.ts` is 503 s. The list by group is in `/Users/brianmeier/dev/tend-worktrees/night-fasttests-REPORT.md`. The compose file is being made fast on `brian/night-fastcompose`; the tracer's starts, the machines file and the two real waits follow. Slow by construction, his to say: the compiled daemon (five files, 5 to 16 s), the packed app (78 s), the seal and layout bed (202 s). To hold the rule: `--timeout=2000` on every `bun test` line and the 200 raised limits removed.
2026-11-29: group A is on main (e6490612cd): `apps/daemon/src/compose.test.ts` runs in about 65 s where it took 487 s, 399 tests inside the default 2 s, all 102 raised limits gone, no production change. All the daemon's tests now take 92 s. The linked-pair tests keep a 25 ms real-time pace per leapt second, which AFTER-88 removes. Groups B to H remain.
2026-11-30, 03:12: a sighting that was the app, not the test: "Home reopened on the same folder shows the Builder as devbox last listed it" failed once in `compose.test.ts` and passed alone. Reproduced 1 time in 30. A reopened Home restarts the far daemon, the far daemon serves its link before it has finished starting and refused `daemon.build` in that window, and Home asks only once: "devbox did not say which build it runs", for good. Fixed on `brian/night-flake81` (a failing test that holds the far daemon in mid-start, then the fix: the far daemon answers its build at once and every other call still waits for the start). 40 runs of the group and 10 of the file after it, none red. To main with the night's stack.
2026-11-30, 03:23: the linked-machine fix is on main at `6099b1cf71`, read by the lead in place of a second reviewer (three small commits; the build was already answered before any door check, so nothing new is answered to anyone). The refusal a starting machine gives now reads "does not answer this over its link yet", since its build is answered.

2026-11-30: the WebKit seal test's layout bed takes 135 to 163 s alone on main (140.7 s on the sign-in join) against a 220 s watchdog, and crossed it once in a whole-suite run beside three agents (FD-R278). The limit stays. The bed is to be cut to the frames that prove its fifteen rules, or split so each part has its own short watchdog; `native/shell/tests/seal.rs`, the row "how long each step of the top document took" in its output names where the time goes.
2026-11-30, later: the seal test failed a second time today on another limit, on the Home's move branch right after its long suites: "the top document did not report within 60 seconds", so the page read no nonce and every frame row was red; two runs after it passed. Not chased by that builder. Same line of work: find what the top page waits on at its start and why 60 s is ever not enough.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: e6490612cd; one of 21 commits. The slow tests it still names are tickets of their own in test-beds.

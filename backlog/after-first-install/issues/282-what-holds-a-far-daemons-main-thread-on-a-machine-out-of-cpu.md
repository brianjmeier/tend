ID: AFTER-282
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# What holds a far daemon's main thread on a machine out of CPU

**Why**: On a machine out of CPU the far daemon's main thread was busy most of every minute and the link's calls timed out. Read in the code, not measured: the Tendies' listing is built whole on every touch and an answer over 256 KB opens a new ssh connection; only a call's first step is timed, so the log names calls at 0 %; every overdue listener fires at once after a start and the revive spacing is a maximum; a close listener is added per write on a socket; the GitHub client rewrites its budget part on every answer.

**What**: Each of the five measured on the bench under a starved CPU, then fixed or ruled out, cheapest first. The timing comes first, since without it the others cannot be ranked.

**How**: The investigator's map with file and line is kept beside the worktrees as `far-daemon-slow-REPORT.md` until this is triaged.

**How it is proved**: The bench under a CPU limit: the link's calls answer inside their allowance with fifty Tendies and their listeners.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox. Not begun.
- 3 Dec, 21:41 (FD-R552): being built. On the bench (fifty Tendies, twenty in a turn, twenty bridges, one window) the main thread was 64 % busy and every named call read 0 %, from one run. In the profile one walk holds 58 % of the main thread's samples: Settings walking up the garden builds the whole roster, with every Tendy's state, to read parent ids, so the cost grows with the square of the Tendies. The roster's watchers on every pulse pay 38 % of it and the window's data push 37 %. Order: the log names what held the thread, then the walk reads ids and parents only. His ruling on the wider question: "let's just do 1 for now and see".

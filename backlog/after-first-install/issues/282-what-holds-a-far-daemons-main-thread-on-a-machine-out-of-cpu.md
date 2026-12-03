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

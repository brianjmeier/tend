ID: AFTER-282
Status: done
Landed: 305e776b46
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
- 3 Dec, 23:02 (FD-R553): on main as 305e776b46, read by two independent reviewers. On the bench (fifty Tendies, twenty in a turn, twenty bridges, one window) the daemon went from 0.70 of a core to 0.35 after the first round and 0.18 to 0.20 after the second; a reviewer measured 0.17 against 0.38 on a busy machine. Three callers built the whole roster to ask about one Tendy (the walk up a garden that Settings makes, a garden's automations, a listener's host); each now asks about one. Old and new answers were compared over 140,067 random cases, all equal but where two machines list one id, where the old answer was wrong. One test holds the rule: a pulse builds the roster as often with six Tendies as with one. The busy line names the roster, the window's data and a program's events; about 43 points on a heavier scene are still unnamed (the adapter reading what a program prints, work after an event's first step). A call cancelled at its deadline says whether the tool only reads or may have made its change, in words the fake garden shares. Left: on every pulse the daemon still works out what every Tendy holds and builds the window's data; for a Tendy on another machine each step of the walk still searches that machine's list, not measured; the invariant's test waits for 150 ms of quiet on the real clock; the bench leaves its scene when interrupted by hand. Not installed yet.

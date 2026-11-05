# UPK-353 — The daemon names every main-thread hold over 50 ms and a test fails when a request family goes over; skill folders are checked once per launch

ID: UPK-353
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-360 (report 214). Station loop passes, closures and heavy reads run on the daemon's main thread, so one slow pass delays every chat load (once "blocked for 182445 ms while the backlog loop pass ran"). Later fixes cut the worst holds, but nothing stopped the next regression: `main-thread-watch.ts` warned only past 1 s, and no test failed when a request family slowed. `conversation-skills.ts` opened and stat-ed five directories on every skill read (up to 3,185 "skill-directory opens" a minute). Brian chose to build only the guard now and leave moving station work off the main thread to the Rust rewrite.

## What

- `watchMainThread` keeps a per-minute tally of every operation step that held the thread over `HOLD_BUDGET_MS` (50 ms), by name and time, beside the 1 s warning. `overBudget()` reads it; each minute that had one logs `[tend] holds over the 50 ms budget in the last 60 s: <operation> ×N (longest M ms)`, busy or not. The clock stays injected.
- `runtime/main-thread-budget.test.ts` drives `boards.present`, `sessions.archived`, the tools listing (a person's and an agent's), `requests.list`, `sessions.transcript` and one loop pass of a fixture station through the watch, against 8 stations × 25 sessions with boards, 600 archived sessions, 300 requests and a 5.3 MB transcript. It runs each family three times, takes the median of the watch's own hold accounting, and fails naming the family and its time when the median is over 50 ms. A fixture loop that holds 100 ms fails it, naming `the station-0 loop pass`.
- `openConversationSkills()` (one per conversation host) checks a state dir's skill directories once per conversation launch and remembers them: a spawn, revive, fork, relaunch or program switch checks them again (`launching`, or a write, which always re-checks what it writes into), and every read inside that launch opens only `SKILL.md` with its O_NOFOLLOW, owner, mode, link-count and digest checks. Before, each skill read opened the five directories twice. A failed read forgets the state dir's checks.
- `backlog/rust-rewrite/modules.md` D3 `runtime` carries the main-thread rule and the 50 ms gate.

The watch measures the synchronous step of each operation, as it always has; work after an operation's first await is not attributed to it. The gate holds the families to that same accounting.

## Comments

- Tests: `runtime/main-thread-watch.test.ts` (80 ms tallied, 20 ms not, the 1 s warning still fires; the minute line), `runtime/main-thread-budget.test.ts` (every family passes; a 100 ms hold fails naming its family), `conversations/conversation-skills.test.ts` (ten reads open the five directories once; a directory opened to others or swapped for a symlink is refused on the next launch, in a new daemon or the same one; a changed or symlinked skill file is refused on read).

# UPK-177 — Log groups keep each failure's reason and its subjects apart, and mail to a resting session revives it or waits quietly

ID: UPK-177
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-267 (report 154), and R-260 and R-263 before it. The log watcher filed reports that blamed one session for hundreds of six-day retries: 344 times for sess-2d37149b, which had logged "is resting — revive it first" twice. In `apps/daemon/src/diagnostics/log-groups.ts` the group key was the kind plus the shaped first message line. `sess-…` was shaped away, and the detail line, which carries the reason, was left out of the key. Every "mail could not be delivered" line fell into one group, whatever its reason or session. Each new line overwrote the group's message, so the watcher read the whole count beside the latest session.

Separately, `requireRunning` refused mail with a plain error whenever the conversation host had no live program. That happens while the record still says the session is alive. `reviveSession` returns early on an alive record, so `mail-delivery` logged the refusal as an error on every retry.

## What

- A group's key also holds the shaped first detail line, so compacting, switching, resting and unavailable are separate groups. Each group counts the ids its lines name: sessions, `R-…`, `#…` and `user@machine`. Each id has its own count, `firstAt` and `lastAt`, newest first. A group keeps 20 ids and counts the rest as `moreSubjects`. `LogGroup` gains `subjects` and `moreSubjects`. The wire decoder reads a listing from an older daemon as having no subjects.
- The watcher's group words say "N times across M sessions since <first>", then each session's own count and last time, then "+N more". `WATCHER_BRIEF` tells the watcher to file "<N> times across <M> sessions since <first>; <session> <K> times, last at <time>", never giving the group's count as one session's. The station reads `subjects` only when present: on a daemon without them it keeps today's "×N · first" line.
- The conversation host's refusal is now a typed `SessionResting` (`packages/tend/src/turn-running.ts`). When mail-delivery meets it with `when: "now"` mail, it revives the session once and delivers. If the program still rests, or the mail is `when: "running"`, the mail waits quietly through R-260's `waitOutBusy`, warned once past `MAIL_BUSY_STUCK_MS` without marking the program stuck. The mail goes when the record changes and the program runs.

Tests: `apps/daemon/src/diagnostics/log-groups.test.ts`, `packages/protocol/src/log-groups-wire.test.ts`, `apps/daemon/src/sessions/session-mail.test.ts` (R-267), `examples/stations/brian/stations/upkeep/{brief,memory,tend.station}.test.ts`.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- Follow-up in the commit "docs(tend): logs.groups says a group is one message and reason, its count spanning subjects with their own counts". The catalogue now tells agents what the listing means, so they never read a group's count as one subject's count. Size: install.

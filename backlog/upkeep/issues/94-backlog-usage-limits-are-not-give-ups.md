# UPK-94 — Backlog: a usage limit is not a failure, a given-up lane rests its worker, and a late report waits on the ticket

ID: UPK-94
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-154 (report 88). THE-6318's spec-review worker (sess-b88dec3e-8e85, devbox) hit Claude Code usage limits on 2026-10-22, and Backlog gave up the lane after its turns kept ending with nothing changed. The worker was still woken at each limit reset, most recently 2026-10-26T12:01Z. It redid its review, and `actions.backlog.report` refused it: the assignment had been abandoned at the give-up. That turn counted as one more failure (6) and mailed station-trouble again. The row read "spec review · round 1 of 3" (working), and Spec refused because the ticket was "under spec review". The ticket was deadlocked.

Causes, found in the code:
- Backlog's roster read (`stations/backlog/io.ts`) dropped the daemon's `waitingForAgent` and `movedFor` facts. A worker held by a usage limit read as having quit, so `settleQuit` (`lib/lanes/store.ts`) struck it with "its turn ended with nothing changed".
- Giving up (`isNotGivenUp`, `rules.ts`) only stopped the lane. Nothing rested the worker, so the daemon's limit handling revived it.
- A quit at a given-up head was struck again, with a fresh station-trouble mail each time.
- In `view.ts` the review loop's "working" situation ranked above the give-up, and `actions.spec` refused while the loop stood.

## What

- Backlog's roster carries `waitingForAgent` and a new `limited` fact (held for an agent, or moved off its program) for each worker. `withRoster` keeps `limited`. A held worker already stands as running. A turn that ends while `limited` only ends the turn: no failure, and the assignment stays open, so the worker carries on after the reset.
- A quit at a head where the lane already gave up only ends the turn, unless a press re-armed the lane. A re-armed try still counts, which the PRs station's one-more-try relies on.
- Backlog's `onGiveUp` rests the lane's worker (`tend.sessions.rest`) for the lanes it owns (spec and spec review). A resting conversation has no limit hold, so a reset doesn't wake it. Builders belong to Workers and are left alone.
- A given-up row reads `Failed N times · <why>` above the review loop, and Spec works on it. A worker's `failed` report now gives its own reason as the why.
- `Failure` carries `limitsKnown`. Failures recorded from now on say `true`. Ones stored before this build decode as `false`. On each pass Backlog clears, once, any give-up stored before this build whose worker's turns ended with nothing changed. That is the mark a usage limit left, and the station can no longer tell those turns apart. The lane then runs again: for THE-6318, a fresh reviewer on a new assignment. A give-up from before with any other cause (a failed report, a stall, an exit) stands.
- `actions.backlog.report` from a lane's own worker after its lane gave up is kept on the ticket's page as a comment proposal marked "filed after the station gave up", by that lane. Brian posts or discards it. The worker is told it waits for Brian. It is not a failure.

## Comments

- Tests (`stations/backlog/backlog.test.ts`, "usage limits and give-ups"), each failing before the fix:
  - Five limit-ended turns leave no failures, no "Failed" row and no lead mail. After the reset, the same worker's spec lands.
  - A genuine give-up rests the worker. When that worker is woken and its turn ends, the count stays at 4, no new mail is sent and no brief is resent.
  - A spec review that gave up reads `Failed 4 times · <reason>` with Spec, rests the reviewer, and Spec is accepted.
  - A review give-up stored before this build, its turns ending with nothing changed, is cleared on the next pass. A new reviewer starts and its approval lands the spec. A genuine one from before stays at 4.
  - A late review from the given-up reviewer waits on the ticket as a "filed after the station gave up" comment with Post, and counts no failure. A session that is not the given-up lane's own is not kept.
  - `io.test.ts`: `movedFor` and `waitingForAgent` read as `limited`, and held reads as `waitingForAgent`.
  - `lib/lanes/memory.test.ts`: a failure stored without `limitsKnown` decodes as `false`.
- A choice the spec left open: the station never recorded which past strikes came from limits. So "all usage-limit failures" is read as "worker give-ups from before this build whose turns ended with nothing changed". A genuine nothing-changed give-up from before gets one more round.
- Gates, after rebasing on `origin/main`: `check-types`, `check-deps`, `stations/backlog` (525 pass), `lib/lanes` (171 pass), `stations/prs` (1963 pass at `--timeout 30000`) and the repo-wide station-source tests (187 pass). At the default 5s timeout and load average ~24, some git-heavy PRs cases time out. Clean `main` fails the same cases at that load.
- The installed daemon's types have no `movedFor` yet, so `io.ts` checks for it before reading it. A daemon that doesn't report moves marks a worker limited only while a limit holds it.
- Landed in the commit that adds this ticket, plus the follow-up that feature-detects `movedFor`. Size: reload.

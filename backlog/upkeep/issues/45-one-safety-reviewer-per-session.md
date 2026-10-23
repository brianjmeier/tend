# UPK-45 — One Safety reviewer per gated session, started with the session, so no session's checks wait behind another's

ID: UPK-45
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-95 (with R-96 and R-97 on the devbox): every gated session's checks went
into one Safety reviewer conversation. `createReviewer` kept one `current`
reviewer and one `starting` promise for the whole station, so checks from many
sessions queued, and past `CHECK_PATIENCE_MS` agents heard "The checker's
review is backed up" while their Bash and Write calls stayed
`PERMISSION_PENDING`. Brian: each session gets its own reviewer, ready before
its first call and kept for the session's life. A checker could not see the
sessions it judges: its `StationProps.sessions` holds only Safety's own, so the
first spec (liveness from Safety's board) was held and replaced.

## What

- SDK: a checker section may declare `gated(tend, sessions, ctx)`;
  `GatedSession` is `{ sessionId, callsign, station }`. `CHECKER_HOOKS`
  (`["check", "gated"]`) names the closures this Tend calls, and admission
  reads its keys from it.
- Daemon: `permissions/gated-sessions.ts` lists the board sessions a checker
  judges: every session when the `tend` door is gated, otherwise conversations
  whose program is a gated door, never the checker's own. Station hosting
  calls `gated` with the whole list when the checker activation starts and
  whenever the list changes, through `watchHeard` (station health's watcher,
  made generic): runs never overlap, an unchanged list is skipped, and a
  failure is logged without touching the session.
- Safety: `createReviewer` keys reviewers by calling session. `gated` starts a
  reviewer for each listed session (preamble plus "Answer only Ready.") and
  archives a reviewer whose session is no longer listed once it holds no check.
  Reviewers carry `safety-reviewer` and `safety-reviews:<session>`. A check
  goes to its session's reviewer, revives it when it rests, starts one only
  when none stands, and never waits on another session's start. Retirement at
  50 reviews happens only with no other check held, spawning the replacement
  before archiving. A held check records its session and reviewer, and a
  verdict from any other reviewer is refused. Checks the old shared reviewer
  still held when this landed are answered by it, and it is archived once it
  owes nothing.
- Safety detects `gated` through `CHECKER_HOOKS` and declares only `check` on
  a Tend without it, where a session's first reviewed call starts its reviewer.
- README and the permission-gate ADR amendment (2026-10-23) describe it.

## Comments

- Decision: listed sessions are those on the board, resting included, so a
  resting session keeps its reviewer and a resting reviewer is revived rather
  than replaced.
- Until Brian installs, Safety runs per-session reviewers started on first
  call with no `gated`, so reviewers of ended sessions are not archived. The
  first `gated` call after the install archives every reviewer whose session
  is no longer listed.
- Landed with the commit "fix(safety): give each gated session its own Safety
  reviewer, started with the session" (size: install).

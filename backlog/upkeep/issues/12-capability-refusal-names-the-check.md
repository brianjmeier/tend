# UPK-12 — A session's capability refusal says which check failed, and a live session is not refused as stopped

ID: UPK-12
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

On dev-brian the daemon logged `the capabilities of session X in <station>
could not be declared: The Tend session credential cannot reach that
procedure` for workers, prs and wf-* sessions, and their tool calls were
refused the same way (R-58, R-59, R-61, R-64). The only such refusal under
`ensureAgentCapabilities` was one line in `evaluateAgentCapabilities`
(`apps/daemon/src/sessions/session-host.ts`): `current.stationId !== issuer ||
!current.session.alive`. It hid which half failed, and a session whose record
read `alive: false` while its terminal still ran (the alive poll or
`markTerminalDead`) stayed refused although its token still resolved.

## What

- The check is two refusals: `The session "X" is registered in station "Y",
  not "Z".` and `The session "X" is not running on this daemon (its record says
  it stopped); revive it.` The second is `SessionNotRunning`, code
  `session-not-running`, in `packages/protocol/src/station-refusals.ts`, decoded
  like the other station refusals.
- `isCredentialRefusal` still counts both sentences, so `tend mcp` keeps
  treating them as final rather than retrying.
- Before declaring, `ensureAgentCapabilities` re-observes a stopped session
  with a terminal: when its adapter says the terminal is alive, the record is
  restored to `alive: true` (same incarnation only) and declaration proceeds.
  A conversation record is not restored: the conversation host writes
  `alive: false` before it releases the program on refresh and rest, so a
  program still in its running map is no proof the record is stale. A stopped
  conversation gets the not-running refusal.

Tests in `apps/daemon/src/sessions/session-host.test.ts`: a record marked
stopped while its terminal runs declares and reads alive again; a session
whose terminal is gone rejects with `SessionNotRunning`; a declaration by a
station that does not hold the session rejects with the station sentence. Two
existing move tests now expect the station sentence.
`packages/protocol/src/station-refusals.test.ts` covers `isCredentialRefusal`.

## Comments

Fixed by the commit containing this ticket, `fix(sessions): a capability
refusal names the failed check and re-observes a stopped session` (daemon and
protocol; install).

Red: all three new tests failed on the old host. Green: `bun install
--frozen-lockfile`, `check-types`, `check-deps`, and the `apps/daemon/src/sessions`,
`apps/daemon/src/transport`, `packages/protocol` and `apps/cli` suites. The
full `apps/daemon packages` run (9921 pass) had three timing failures under
load average 18 (`grant-call tail reads…`, `retains more than 2,000 calls…`,
`the sign-in question end to end…`); each passes and fails on reruns, the
first also fails on unchanged main.

Devbox evidence before the install (build 0.0.1-alpha.127, old sentence, so
the log cannot yet say which branch fired): 31 refusals since 2026-10-21,
across workers, prs and wf-* sessions. Every refused session checked is a pi
conversation; `sess-8e439eb1-b25a` was refused in "workers" at 15:46:20, six
seconds after its program started, while its transcript kept growing until
16:13. The issuer comes from `resolveAgent` on each call, so the station
branch needs a move racing the call; `sess-dc59402d-cc5e` was refused once
in "prs" and once in "workers" and has moved between them. After the install,
`grep "could not be declared" -A1 daemon.log` on dev-brian names the branch.

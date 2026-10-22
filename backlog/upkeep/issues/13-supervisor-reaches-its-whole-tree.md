# UPK-13 — A supervisor can read and wait on its own children and grandchildren wherever they stand

ID: UPK-13
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

inspect, logs, wait, cancel, retry and archive on an older returned Worker in
the caller's own tree answered "Worker is not visible in this station", and a
grandchild was refused with "A supervisor may control only its own direct
background child" (R-26, R-51, R-66). A PRs session that delegated through
`actions.workers.delegate` could not inspect, read, wait on, or hear the rest
notice of that child: UPK-02's builder rested with supervisor null and its
keeper was never told. The supervisor had been recorded at launch, then a
reconcile wiped it, because the delegating session was not one of Workers'
own sessions.

## What

Station only (`examples/stations/brian/lib/`):

- `worker-recovery.ts` splits `ownedWorker` in two. `readableWorker`
  (inspect, logs, wait) and `controllableWorker` (cancel, retry, archive)
  both find the entry in this roster first, then in the sibling profile's
  roster (`peerRosters`, from `profile-workers.ts`). Both accept any ancestor:
  `worker-ancestry.ts` follows the supervisor chain for up to 32 levels.
  `readableWorker` accepts archived and departed entries that have a session.
  When the entry stands in the sibling station, a session's logs or wait is
  asked of that station's own action as that session
  (`tend.actions.invoke`), because a station reads only its own transcripts.
  `controllableWorker` refuses archived, departed and gone Workers, asks Tend
  whether the session is gone (`sessions.await` until `gone`) instead of
  reading the station's session list, and sends a Worker in the sibling
  station to that station's actions. Each refusal names its cause: unknown
  id, not in your tree, archived, left, gone.
- Archive checks ancestry the same way (`worker-retirement.ts`), so a
  supervisor archives a failed launch its child started.
- Workers' inspect and logs are `access: "all"`, and published to every
  profile's Workers (`worker-capabilities.ts`, with wait). A session from
  another station sees only the Workers below it in a roster brief or an
  inspect.
- `supervisorsAway` (`supervisor-mail.ts`) asks Tend which supervisors outside
  Workers still stand. `reconciledEntries` keeps those supervisors, and supervisor
  mail (launch failures, rest scans, claims, completions) reaches them. A
  background delegate from another station's session stays that session's
  supervised child. The delegate description in `stations/workers/station.ts`
  now says so.

Tests: `worker-delegation.test.ts` (a departed grandchild's logs and wait; an
outsider and an unknown id refused by name; a grandchild cancelled, an
archived one refused; a PRs caller's wait answered through Workers; a
delegate from another station keeps its supervisor; an ancestor archives a
grandchild and a failed launch) and `supervisor-mail.test.ts` (a supervisor
alive elsewhere gets its rest notice; one Tend answers gone does not).

## Comments

Fixed in tend (station code; reload). Station code mirrored into the setup's
`contexts/workers/` and `contexts/prs/`, and pushed to ai-sharing `main`.

# UPK-65 — Every Worker is granted the PRs station's session reads and writes, so actions.prs.* reaches its catalogue

ID: UPK-65
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-122 (report 76): sleek-kite, a Claude Code Worker, saw no `actions.prs.*` in
its tool list, only `actions.workers.to-prs`. It fell back to raw `gh`, and so
to Bash review. The cause is candidate (2), and the session's start time had
nothing to do with it. A fresh Upkeep Worker on the Mac had no `actions.prs.*`
in `tend tools` either, while the live PRs station offered `find`, `view`,
`diff`, `checkLogs` and the UPK-61 writes with access "all".

Access "all" only makes an action one that any station may grant. The agent
catalogue lists a foreign action only when the session's owning station grants
it (`apps/daemon/src/transport/procedures.ts:1126` → `projectAgentActionTools`,
`:249`), and calls are admitted against the same grant. Every Worker's grant
comes from `workerCapabilityProfile` (`examples/stations/brian/lib/worker-capabilities.ts`),
which named no PR read or write. Candidate (1) holds already: a reload changes
the station's activation fingerprint, which is part of the session's tool
surface. The changes feed then re-reads, re-declares grants and says
"changed", covered by `daemon-server.test.ts` ("a session's changes feed says
changed when its own tool list changes"). Candidate (3) was never reached.

The fix stays in station code. Making the daemon list access-"all" actions
without a grant would let any session, Safety reviewers included, call
`actions.prs.merge`.

## What

- `lib/worker-capabilities.ts`: `PR_SESSION_ACTIONS` lists the 4 reads and
  11 writes. `workerCapabilityProfile` grants them on the configured PRs
  station id to every Worker of every station (workers, prs, backlog, upkeep,
  retrospective). Lead, Backlog spec-conversation and Safety reviewer grants
  are unchanged.
- No new daemon procedure or kit field, so nothing to feature-detect. Running
  Workers get the verbs on the station reload: the declaration re-runs and the
  bridge sends `tools/list_changed`.
- Tests: `lib/worker-capabilities.test.ts` checks that a Worker of any station
  holds `actions.prs.find` and the other verbs, on a renamed PRs station too,
  and never `prs.close` or `prs.review`. `stations/prs/read-actions-access.test.ts`
  checks that the granted list equals the station's reads plus `WRITE_ACTIONS`,
  each access "all".

## Comments

- Fix commit: see `fix(stations): every Worker is granted the PRs station's session reads and writes` on tend main.
- Size: reload.

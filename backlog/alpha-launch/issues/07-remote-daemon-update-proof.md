# AL-07 — A host update brings each enrolled remote daemon forward

ID: AL-07
Status: ready-for-agent
Type: task
Priority: alpha
Created: 2026-09-26
Blocked by: REL-01 for a signed N→N+1 artifact
Spec: [Alpha launch](../spec.md)

## Problem

REL-04 owns the desktop updater and explicitly excludes remote daemons for
an unmerged REL-03 ticket. Brian wants to update the host once and have its
remote daemons update promptly, even when they continually have work. The
alpha.47→48 cutover needed a one-time manual procedure; the newer force-hold
and remote update code has not had a signed public N→N+1 release proof.

## Outcome and acceptance

- [ ] Give the host a reviewed, versioned remote-update owner: each enrolled
  machine receives the exact compatible daemon artifact through an
  authenticated path, stages it, backs up state, and reports an exact
  version/health receipt. A failed stage or stop leaves the old daemon
  running or rolls back to it.
- [ ] Fence new turns when update begins and cut over promptly even if an
  existing long turn must be interrupted, per Brian's earlier ruling.
  Persist the interruption fact; resume only a turn that was active and can
  safely resume. A merely alive but idle session must remain idle.
- [ ] Test host N→N+1 with remote Linux N, both under ongoing Work; check
  matching build IDs, source transfer, station activation, session/mail
  state and reconnection from desktop and phone. Repeat with Mac offline at
  the start: no remote self-update is implied, but the next authenticated
  host contact must converge automatically and report pending meanwhile.
- [ ] Document the operator-visible status and rollback path. Local CI and
  a disposable machine proof precede touching the daily-driver devbox.

## Comments

2026-09-27 — A [source and proof audit](../evidence/2026-09-27-al07-remote-update-audit.md)
found the machine-specific forced hold, durable active-turn interruption,
idle-session rule, exact candidate health validation and rollback/recovery
paths already implemented with focused tests. The remaining gate is their
combined host N→N+1 proof on a disposable Linux service, followed by signed
public artifact, offline-convergence and client-reconnection evidence. The
alpha.47→48 helper is pinned to that one historical cutover and should not be
treated as a general release owner. This ticket stays open.

2026-09-27 — A [local Linux provisioner gate](../evidence/2026-09-27-al07-local-linux-gate.md)
now exercises the production deployment shell and a disposable service
fixture. Exact bytes and health succeed; wrong candidate health retains
predecessor custody; a refused forced hold prevents service stop. It does not
close active-turn/mail, offline convergence, signed artifact, or client
reconnection acceptance. This ticket remains open.

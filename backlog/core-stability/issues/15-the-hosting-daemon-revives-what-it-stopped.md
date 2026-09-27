# CS-15 — The hosting daemon revives what it stopped: an update needs no client

ID: CS-15
Status: ready-for-agent
Type: feature
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Brian, 2026-09-21: "why is the sweep local? I would prefer the remote daemon (or wherever the
station is running) to hold notice of what is running and revive. This should also not only
apply to the workers context but to the workers primitive in general, to all agents that were
running. This way, in the future, if we roll out an OTA update to a remote daemon and we are
not connected to the mac, that update can be applied and agents keep going without any client
doing anything."

What the code does today (`conversations/conversation-host.ts` `bootReconcile`,
`bootstrap/boot-revive.ts`, `bootstrap/daemon-sidecar.ts`): every daemon — Mac and devbox
alike — runs the same sweep over its own state document, and the sweep already covers every
conversation session, not one station. The gap is *what gets stamped*. `restedByDaemon` is
written only by the next boot's reconcile, for records that still read alive — i.e. only
after a daemon that **died**. A daemon that stops **gracefully** (SIGTERM drain: a redeploy,
an OTA restart, `systemctl restart`) takes its pi children down through the ordinary exit
path, so by the next boot every record already reads `alive: false, status: exited` and the
reconcile stamps nothing. The devbox journal for the alpha.46 redeploy shows exactly that:
`SIGTERM received; draining` → `exiting 0` → `starting` → `ready`, and not one revive.

So the only sweep that ever revived a remote session was the Mac's: the Mac daemon is killed
by the app swap (exits 1), its reconcile stamps the remote sessions mirrored in its document,
and its sweep forwards `sessions.revive` over the tunnel — which is why CS-13 saw those
revives fail during the handover window, and why an update applied while the Mac is away
leaves every agent on the devbox resting until a client shows up.

## Outcome

The daemon that hosts a session owns the fact that it was running. A daemon stopping — by
signal, by drain, by replacement — writes `restedByDaemon` on each child it takes, at that
moment; its own next boot revives exactly those, on that machine, with no client involved. A
remote daemon updated OTA while the Mac is closed comes back with its agents running. The
Mac's sweep revives only what the Mac hosts.

## Acceptance criteria

- [ ] The drain (`conversation-host.ts` `takeChild` / stop) stamps `restedByDaemon: true` on
  every conversation it stops; `bootReconcile` keeps stamping the ungraceful case (records
  still alive at boot).
- [ ] The boot sweep on any daemon revives only the sessions that daemon hosts (`machine` is
  its own); the Mac no longer forwards revives for remote sessions at boot. (A person's Revive
  press still forwards as today.)
- [ ] Test: a host with two standing children stops gracefully → both records read
  `restedByDaemon` → a new host over the same document boots → the sweep revives both, in
  order, a breath apart. A second test: a record the person rested (`sessions.rest`) is not
  stamped and not revived.
- [ ] Live proof: `systemctl --user restart dev.michiadas.tend.daemon` on dev-brian with the
  Mac's link down → the devbox journal shows `revived N of M` and the sessions are alive when
  the Mac reconnects.
- [ ] CS-13's retry-on-readiness becomes the Mac's concern for Mac-hosted sessions only; note
  it there.

## Comments

- 2026-09-21 — Filed from Brian's ruling after the alpha.46 install; the devbox journal is the
  evidence that a graceful restart revives nothing.

- 2026-09-23 — From PR #282 (C6; CS-15 itself is not built there). A graceful `host.stop()`
  already stamps `restedByDaemon` on every standing conversation, and the next host's boot
  sweep revives it: `apps/daemon/src/conversations/conversation-host.test.ts`, "a daemon
  restart rests every conversation; revive resumes it whole" and "the daemon's mark: stamped
  when the daemon rests a child, …" (both on main too), and #282's "a graceful stop stamps a
  switched conversation, and the next boot's sweep revives it on the target with its handoff
  still pending (C6)". So the unit claim that only the ungraceful path stamps is not what the
  host does. What this ticket still owns, and #282 does not settle, is whether the daemon's
  real SIGTERM drain reaches `host.stop()` before the children exit; the devbox journal says
  something on that path revives nothing.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#2 (P0)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Verified in code: restedByDaemon is currently stamped only in bootReconcile's ungraceful-death path (apps/daemon/src/conversations/conversation-host.ts:1952), never in the graceful drain/takeChild path — exactly the gap the ticket describes. Implementing this correctly means touching daemon lifecycle drain ordering across two daemons (Mac and remote) plus the boot sweep's scoping logic; real risk of subtle sequencing bugs (this is the same code area CS-13 found a live bug in).

Definition gaps:

- Live-proof step (systemctl --user restart on dev-brian with the Mac link down, checking the devbox journal) needs the real devbox and cannot be verified by an agent alone.

Needs Brian:

- Brian (or someone with dev-brian access) needs to run the live systemctl restart proof and confirm the journal shows 'revived N of M'.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

# CS-08 — Reap the processes a worker leaves behind

ID: CS-08
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-11
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Nothing owns the processes a worker spawns. A worker's agent runs inside the
remote daemon's own cgroup (`dev.michiadas.tend.daemon.service`) with no
process group or scope of its own, so anything it backgrounds outlives its
shell, is reparented to `systemd --user`, and runs until the box reboots.
Workspace removal (`examples/contexts/brian/lib/managed-workspaces.ts:644-646`)
is filesystem-only: rename to `.<slot>-<uuid>.remove`, then `rm`; the agent's
kill (`conversations/pi-rpc-client.ts:214,255`) only signals the direct child.

Found 2026-09-11 on `dev-brian` (8 cores): six `bun -e 'while(true){}'` from a
removed worker workspace (`882482aa…`, cwd `(deleted)`) had each pinned a core
for 18 hours, and three headless-Chrome trees (agent-browser) from another
removed workspace (`11aaab71…`) had idled for 3 days. With a 20-worker `bun
test` run on top, load reached 32.6 and the remote daemon could not answer
RPCs inside the 5 s request deadline
(`transport/daemon-channel-client.ts:344`), so the Mac daemon retired the SSH
master every 4–5 minutes and the desk showed `reconnecting · attempt N` all
day; eventually `sshd` itself stopped answering the IAP tunnel's banner
exchange for every client. The reconnect machinery behaved as designed — the
host was starved by leaked work.

## Outcome

A worker's processes are a unit the daemon can enumerate and end. Ending a
worker session or removing its workspace ends everything it started; nothing
a worker backgrounds survives it. A host cannot be starved by workers that no
longer exist.

## Acceptance criteria

- [ ] Each worker's agent starts in its own process group (or a transient
  `systemd-run --user --scope` where systemd is present), recorded with the
  workspace so removal can find it without the agent alive.
- [ ] Ending a session and `workspaces.remove` both terminate the group
  (TERM, a grace window, KILL) before the checkout is unlinked; a group that
  refuses to die is reported, not ignored.
- [ ] Daemon start reaps groups whose workspace no longer exists (the
  `.remove` quarantine or a missing slot), so a crash mid-removal cannot
  leak.
- [ ] A test proves a backgrounded `while(true)` in a worker is gone after
  the worker is removed; the acceptance harness covers the systemd path.
- [ ] `docs/pairing-on-workers.md` (or the workers README) states that a
  worker's processes end with it.

## Open questions / prerequisites

- The remote channel's request deadline (5 s) is a transport-death heuristic;
  under host starvation every slow RPC looks like a dropped connection and
  the redial tears down the IAP tunnel, which is expensive. Consider letting a
  deadline retire the master only when the SSH keepalive also misses, or
  raising the RPC deadline above the keepalive window. Out of scope here;
  note for CS-03's follow-up.
- Should a worker's live CPU/memory be visible on the Workers desk, so a
  starved host is diagnosable from Tend rather than from `ssh … uptime`?

## Comments

2026-09-11 — Opened from a live diagnosis of the reconnecting banner. Evidence:
Mac `daemon.log` (bursts starting with `the channel request timed out` at
15:09, 15:13, 15:14, 15:19, 15:23, 15:28, 15:31, 15:39 UTC), `dev-brian`
`ps --sort=-pcpu` and `/proc/<pid>/cgroup` for the leaked pids.

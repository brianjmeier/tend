# CS-08 — Reap the processes a worker leaves behind

ID: CS-08
Status: ready-for-human
Type: bug
Priority: unprioritized
Created: 2026-09-11
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: XS
Model: Brian (human)
Effort: low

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

- [x] Each conversation's agent starts in its own process group (`detached`
  spawn in `conversations/pi-rpc-client.ts`), noted beside its launch files
  (`conversations/process-groups.ts`, `<session>.process-group`) so a boot can
  find it without the agent or this daemon alive.
- [x] Ending a session terminates the group (TERM, a grace window, KILL) before
  the close resolves; archive's order is rest → owner's `remove` hook → record,
  so `workspaces.remove` unlinks a checkout with nothing running in it. A group
  that outlives SIGKILL is reported and its note kept.
- [x] Daemon start reaps every noted group this daemon does not hold
  (`bootReconcile`), so a crash mid-conversation cannot leak; a note from
  another boot is dropped unsignalled.
- [x] Tests prove a backgrounded `while(true)` dies with its owner: at the
  client (`pi-rpc-client.test.ts`), at the host through `rest` and through a
  reboot (`conversation-host.test.ts`), and against a real detached group
  (`process-groups.test.ts`). Grace windows run on Effect's `TestClock`.
- [x] The workers README states that a Worker's processes end with it.
- [ ] Linux proof on a real box: run the three suites above on `dev-brian`
  once, and record the measured time a SIGKILLed group takes to disappear
  (the research note measured ~1.9 s; the budget allows 3 s).

## Open questions / prerequisites

- **systemd scope (follow-up).** A process group is what every platform has;
  a tool that `setsid`s out of it escapes. On Linux with systemd the stronger
  unit is a transient scope — prefix the launch with
  `systemd-run --user --scope --quiet --unit tend-<session> --` and end it with
  `systemctl --user kill`. Needs the remote install path and a Linux box to
  prove; not shipped here.
- **Effect-native pi client (follow-up).** The group's retirement is an
  interruptible Effect, but `pi-rpc-client.ts` still holds the child with
  promise resolvers and runs the retirement from the drain callback. An
  `acquireRelease` bracket around the spawn would make "spawned ⇒ retired" a
  property of the code's shape rather than of the `beforeDrain` convention;
  that is a rewrite of a 27-test file — filed as
  [EFF-06](../../effect-runtime/issues/06-effect-native-pi-client.md).
- **The shell's attachments.** `native/tend-shell/src/desktop/attachment.rs`
  kills only the direct child of a PTY attachment; the PTY hangup reaches the
  foreground group, but a backgrounded, re-sessioned process is the same
  shape of leak on the Mac. Separate ticket, Rust-side.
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

2026-09-11 — Built on a worktree. The unit is a process group, not a systemd
scope: it works on the Mac and on Linux alike and needs no install change.
Verified on Darwin arm64: with `detached` removed the client test fails (the
loop outlives its owner), with it the loop is gone within the close. The
remote unit's `KillMode=process` (CS-04) is untouched — the daemon, not
systemd, ends what it owns.

2026-09-16 — Backlog sweep: built and merged; the one open criterion is the Linux proof on `dev-brian`, which only Brian's machine can give, so the status is ready-for-human until that measurement is recorded.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-human** (launch-critical).
Ranked **#18 (P0)** in the 2026-09-22 prioritization.
Assignment: XS · Brian (human) · low effort — Implementation is done and merged; the sole remaining item is a live hardware measurement only Brian's machine can produce. An agent could pre-write the exact commands into the ticket for Brian to paste output from, but cannot run them.

Definition gaps:

- The one open acceptance box ('Linux proof on a real box: run the three suites... and record the measured SIGKILL-to-gone time') can only be executed on dev-brian itself; no agent can close it.

Needs Brian:

- Brian (or someone with dev-brian access) needs to run the three suites on the real box once and paste the measured kill-to-gone time into the ticket.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

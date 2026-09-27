# CS-18 — A machine Tend refuses says which check failed, instead of "the connection dropped"

ID: CS-18
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: headless run of main 615df5b3, 2026-09-23 (runbook §6 and §8.7)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

A context declared `ssh({ host: "devbox" })`. The provisioner refused the
machine at its login-shell check, and the frame reads
**Reconnecting · devbox … the connection dropped** and retries forever. The real
reason is only in the daemon log, and even there it is one generic sentence.
Someone bringing their own Linux box (LD-05) sees a network fault and has
nothing to fix.

What the provisioner requires (from the run, `machine-provisioner.ts:1915-2050`):

1. `uname -s` = Linux, `uname -m` = x86_64, `id -u`, and the `PREFLIGHT_TARGET`
   script.
2. **A silent login shell.** `remoteUserCommand(["/bin/sh","-c","printf …"])`
   must print exactly its marker (`:1948-1962`). A `/etc/profile.d/*.sh` that
   prints anything under `sh -l` fails it. In the run this was
   `/etc/profile.d/nvm.sh` printing `nvm`.
3. **systemd `--user` with linger.**
   `proveRemoteUserServicePrerequisites`
   (`apps/daemon/src/machines/remote-user-service.ts:440-455`) needs
   `loginctl show-user <uid> --property=Linger` = `yes`, a working
   `systemctl --user`, and the unit. docs/decisions.md:935-938 promises this is
   "refused with actionable copy before cutover". The copy exists only in the
   maintenance bootstrap (`remote-maintenance-bootstrap-ssh.ts:396-398`,
   "sudo loginctl enable-linger …"), not on this path.

How the reason is lost:

- Every check before the persistent service throws the same
  `unsupported(machineId)` (`machine-provisioner.ts:1039-1040`), with the copy
  `The machine "…" does not support Tend's Linux/x64 runtime.`
  (`apps/daemon/src/runtime/product-copy.ts:10`). In the run the stack points
  at `:1961`, the login-shell check. The sentence says nothing about the shell.
- A failed linger/systemd prerequisite becomes `unavailable(connection.id)`
  with no reason (`machine-provisioner.ts:2045-2049`). That is a *transient*
  failure, so it is retried.
- The supervisor maps any error that is not a `MachineUnavailable` with a reason
  to `"transport"`
  (`apps/daemon/src/machines/remote-machine-supervisor.ts:147-148`, used at
  `:154`). `packages/protocol/src/connection-state.ts:153` renders that as
  "the connection dropped". `ConnectionFailureReason` has no member for "this
  machine was refused" (`connection-state.ts:19-33`).

This is the same pattern as CS-09 (a refusal narrated as a dead socket), with a
different producer. CS-09 covers the stream's `resource-busy`. This ticket
covers the provisioner's refusal.

Evidence: [the frame, Reconnecting · devbox](../evidence/2026-09-23-headless-run/16-devbox-blocked.png),
[the daemon log's only line about it](../evidence/2026-09-23-headless-run/devbox-refusal-daemon-log.txt).

## Outcome

A machine the provisioner refuses is shown as **refused**, not reconnecting, and
the sentence names the check and what to do. For example: "The login shell on
devbox prints output (`nvm`); Tend needs `sh -l` to be silent." or
"systemd --user lingering is off for brian on devbox: run `sudo loginctl
enable-linger brian`." A refusal is not retried on the transient schedule. It is
tried again when the person presses Retry or the machine's declaration changes.
The daemon log carries the same sentence.

## Acceptance criteria

- [ ] Each provisioner check (system, architecture, uid, preflight, login shell,
  home, linger, `systemctl --user`, unit) refuses with its own sentence,
  including a bounded excerpt of what the remote printed when that is the
  cause. Proof: `machine-provisioner.test.ts` cases, one per check, using the
  existing fixture command map.
- [ ] The supervisor carries a refusal as a terminal state with that sentence.
  It is not `"transport"` and it is not retried on the backoff. Proof: a
  `remote-machine-supervisor` test, and a `connection-state-cases.json` row for
  the new state or reason.
- [ ] The context frame shows the sentence and a Retry. Proof: a renderer test
  on the frame, plus a screenshot of the devbox context from the live harness
  under `../evidence/` (a container whose `/etc/profile.d` prints is enough to
  reproduce, runbook §6).
- [ ] The remote-machine requirements (silent login shell, linger, systemd
  --user, curl, flock, GNU coreutils) are listed in one place a stranger reads
  (docs/getting-started or the LD-05 output). Proof: the doc diff.

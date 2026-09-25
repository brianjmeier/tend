# LD-10b disposable stock-SSH VM proof — 2026-09-25

Source: current-main replay `d8df9e3dfb76960c1e7235dd9ab84c4081039356`.
Target: **new** OrbStack `debian:bookworm` amd64 VM
`tend-ld10b-stockssh-20260925`, created with `--isolated`, 2 GiB memory
and an 8 GiB disk. The older partial `tend-ld10b-proof` VM stayed stopped
and untouched. The installed Mac Tend state was never read or written.

The user specifically authorized this disposable VM, an `openssh-server`
install only inside it, loopback with temporary keys, and removal afterward.
The VM's default user was `brianmeier` UID 501; `uname -m` returned
`x86_64`. Linger was already enabled, and the user manager reported
`running` through the later stock-SSH session. The deterministic Tend
service root and unit were absent before the attempt.

## Stock SSH boundary

Installed VM package `openssh-server` version `1:9.2p1-2+deb12u10`
with `--no-install-recommends`. Its package service was immediately stopped
and disabled; final `systemctl` checks returned `inactive` and `disabled`.
A separate temporary `sshd` used an Ed25519 host key under private
`/run/tld10b-stockssh-20260925/`, an owner-private authorized key,
key-only authentication, `AllowUsers brianmeier`, no root login, no agent,
TCP, X11 or tunnel forwarding, and `ListenAddress 127.0.0.1`, port 17622.
VM `ss -ltn` showed only `127.0.0.1:17622`. Mac `lsof` showed OrbStack
forwarding only `127.0.0.1:17622`. No public listener was opened.

The VM host-key fingerprint and Mac `ssh-keyscan` fingerprint agreed:
`SHA256:NqES0ip75bNKlPNv7dO701J/wmdEwY//zCC9syeY9ao`.
Mac connected with a temporary Ed25519 client key and
`StrictHostKeyChecking=yes`/the pinned task-specific `known_hosts`.
Authenticated remote commands returned UID 501, `x86_64`, and a running
user manager; the Tend user service was `inactive`.

## Ordinary managed-fresh attempt

A copy of the reviewed proof harness used the production
`createSshConnectionPool` and `createRemoteDaemonProvisioner` over this
stock server. A task-local `ssh` wrapper supplied only the task-specific
SSH config; it forwarded all production argv to `/usr/bin/ssh`.
The harness chose `managedFresh: true` and
`readHomeGrantAuthority: async () => undefined`, so no phone, relay,
gateway, or automatic machine-door activation was authorized.

The harness validated the exact packaged artifact bytes against its
descriptor before connecting:

| Artifact | SHA-256 |
| --- | --- |
| runtime archive | `f8060c2cdc7f39619208ec00566b087f9a2aaa78bf60079da3e1ea19a214efbc` |
| uncompressed runtime | `091ca0bd3608eb585b0748b27d4db8e44685ecdb23ea838ef115a391a5b99d1b` |
| daemon bundle | `1017ce5e8e331680547ec68fd11fadf147bc141e30a9fd9c18a5ddede1f249b0` |
| phone-only bundle | `ed28b561073dd04f356f14fe90eb03bb80d1ae1770df21fa727784b373422509` |

Production SSH identity resolved to `brianmeier@127.0.0.1`; the deliberate
proof machine ID was `brianmeier@tld10bstock`. The provisioner confirmed
owner UID 501, `/home/brianmeier`, amd64 architecture, absent Tend root and
unit, then entered ordinary deployment. It made only the private
`managed-fresh-cutover-v1.intent` (140 bytes, mode 0600) and empty
`provision.gate` (mode 0600). The transaction holder did not remain
recognizable to the exact lock inspector, and no artifact or unit was
installed. The run was interrupted after prolonged lock polling; its local
SSH master exited. A read-only final VM check showed only those two root
files and `LoadState=not-found`, `ActiveState=inactive`, `MainPID=0`.

## Isolated exact-holder diagnosis

On a separate owner-private scratch gate, the **unmodified** production
`HOLD_TRANSACTION_LOCK` was sent through the same production
`SshConnection.spawnRemote` with `ControlMaster=no` and `ControlPath=none`.
The lock appeared as `0123456789abcdef0123456789abcdef 21855 501`, stayed
held, and disappeared after `releaseStdin()`; the SSH child joined exit 0
with empty stdout/stderr. The scratch directory then contained only its
original gate.

While held, the process was UID 501 in all four `/proc/<pid>/status` UID
fields. However `/proc/<pid>/cmdline` was **2,367 bytes**, versus **2,355
bytes** for Tend's byte-exact expected argv. Its first elements were
`/usr/bin/sh`, `sh`, `-c`; Tend expects `sh`, `-c`. The first byte differs
at offset zero (`/` versus `s`), with one extra 12-byte NUL-terminated
`/usr/bin/sh` element. This exact refusal is correct. VM process listings
labelled its amd64 `sshd` processes `[rosetta]`; the extra argv element is
consistent with that emulation layer, though a native amd64 host would be
needed to isolate the cause fully. This stock-SSH result is distinct from
the previous OrbStack SSH-proxy `/bin/sh` prefix observation.

No product byte was changed to relax process identity. This VM does not
complete the ordinary cutover or signed phone failover gate. Automatic
machine doors remain **OFF**. A native amd64 Linux host with stock SSH is
the remaining route for the exact end-to-end service proof.

## VM retirement

The temporary `sshd` PID 6138 was verified against its private pidfile,
stopped, and the VM listener disappeared; the package service remained
`inactive`. `orbctl delete -f tend-ld10b-stockssh-20260925` then returned
success. A fresh `orbctl list` showed only the older
`tend-ld10b-proof` VM, still `stopped`, and Mac `lsof` found no listener on
port 17622. The task-local temporary client private/public keys and pinned
`known_hosts` were removed. No Tend phone or machine route was opened.

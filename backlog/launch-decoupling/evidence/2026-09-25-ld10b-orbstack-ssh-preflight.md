# LD-10b isolated VM preflight and stopped provisioning attempt

Source: current-main replay `/private/tmp/tend-ld10b-after-394@7e93169f`.
Target: disposable OrbStack Debian 12 amd64 VM `tend-ld10b-proof`.
The initial preflight used no daemon provisioning. The later attempt and its
partial VM state are recorded below. No installed Mac Tend state, public
listener, paid relay, or automatic phone activation was used.

## Pinned SSH and forwarding

`ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/private/tmp/tend-ld10b-vm-known-hosts tend-ld10b-proof@orb id`
returned VM user `brianmeier`, UID 501. The SSH alias is OrbStack's machine
selector; its displayed SSH user is not the Linux account name.

The VM has a running systemd user manager. Before provisioning,
`/home/brianmeier/.local/share/dev.michiadas.tend` and
`/home/brianmeier/.config/systemd/user/dev.michiadas.tend.daemon.service`
were absent; `systemctl --user is-active dev.michiadas.tend.daemon.service`
returned `inactive` (exit 3).

For the separate local-forward smoke, VM
`systemd-socket-activate --listen=127.0.0.1:17431 --accept --inetd /bin/echo tend-local-forward-v1`
and Mac
`ssh -L 127.0.0.1:17432:127.0.0.1:17431 -N -T -o ExitOnForwardFailure=yes tend-ld10b-proof@orb`
returned exactly `tend-local-forward-v1` to
`nc -d -w 3 127.0.0.1 17432`. Both held processes were stopped and joined;
Mac and VM had no remaining smoke listener.

OrbStack automatically forwards a VM loopback listener to Mac loopback on
the same port. An attempted extra `ssh -L` on relay port 17531 failed
`Address already in use`; the relay was stopped and both listeners were
verified empty before this fresh run. No forwarding policy was changed.

## Fresh loopback relay

`bun build apps/relay/relay-entry.ts --target=bun --outfile=/private/tmp/tend-ld10b-relay-8ce1b4d7.mjs`
produced 64,389 bytes, SHA-256
`b9e335ebaee274b72720df076c83b3aa9929558b2430e3d558baa361496a5279`.
The transferred VM bundle has the same SHA-256. It runs through the previously
verified compiled Linux runtime SHA-256
`091ca0bd3608eb585b0748b27d4db8e44685ecdb23ea838ef115a391a5b99d1b`.

VM relay directory:
`/home/brianmeier/tend-ld10b-proof-relay-9f72ab64` (owner UID 501,
mode 0700). `relay.mjs`, `home-fence.sqlite`, and
`machine-fence.sqlite` are all mode 0600. The relay process is held over
pinned SSH with:

```text
PORT=17539
TEND_RELAY_BIND=127.0.0.1
TEND_RELAY_PUBLIC_URL=http://127.0.0.1:17539
TEND_RELAY_HOME_FENCE_PATH=/home/brianmeier/tend-ld10b-proof-relay-9f72ab64/home-fence.sqlite
TEND_RELAY_MACHINE_FENCE_PATH=/home/brianmeier/tend-ld10b-proof-relay-9f72ab64/machine-fence.sqlite
TEND_RELAY_BUILD=ld10bvm17539.20260925
```

`lsof -nP -iTCP:17539 -sTCP:LISTEN` on Mac showed only OrbStack on
`127.0.0.1:17539`; VM `ss -ltn` showed the relay only on
`127.0.0.1:17539`. No `ssh -L` is layered on this relay.
Mac and VM `GET http://127.0.0.1:17539/health` both returned
`{"relay":"tend","homes":0}` initially, then `homes:1` and `homes:2`
while two disposable homes were connected, then `homes:0` after both sockets
were stopped and joined.

Both home-auth WebSocket hellos included
`0.0.1-alpha.46+ld10bvm17539.20260925` and the machine door.
With two distinct disposable installation IDs, a machine-enrollment POST
for installation A signed by home B returned 401; the reverse returned 401.
Each installation signed by its own home returned 200, even with the same
machine route ID under the two different installation IDs. These disposable
home sockets are closed; the relay remains running for the later proof.

VM SHA-256 after tenancy preflight:

```text
b9e335ebaee274b72720df076c83b3aa9929558b2430e3d558baa361496a5279  relay.mjs
4319da609c2134117a5a0b3d9b3565ac52637bc38f8afa082be963cc513d77b5  home-fence.sqlite
a2c959954a84b4408a8155b61c79238a7589d671b1735b9bdc38ace6ba9a96ef  machine-fence.sqlite
```

## Exact package facts before service installation

`native/tend-shell/binaries/tend-linux-x64.artifact.json` on source
`7e93169f` declares and local hashes/byte counts confirmed:

| Artifact | SHA-256 | Bytes |
| --- | --- | ---: |
| runtime archive | `f8060c2cdc7f39619208ec00566b087f9a2aaa78bf60079da3e1ea19a214efbc` | 36,432,093 |
| uncompressed runtime | `091ca0bd3608eb585b0748b27d4db8e44685ecdb23ea838ef115a391a5b99d1b` | 81,327,584 |
| daemon bundle | `1017ce5e8e331680547ec68fd11fadf147bc141e30a9fd9c18a5ddede1f249b0` | 6,227,599 |
| phone-only bundle | `ed28b561073dd04f356f14fe90eb03bb80d1ae1770df21fa727784b373422509` | 455,107 |

The VM's existing disposable compiled runtime
`/home/brianmeier/tend-bun-maint-v1-091ca0bd` was re-hashed to the exact
runtime digest above.

All four current-main package files were also transferred to a separate fresh
VM staging directory
`/home/brianmeier/tend-ld10b-proof-artifacts-9f72ab64` (mode 0700).
Every staged file is mode 0600. VM `sha256sum` and `wc -c` matched the
archive, daemon and phone-only digest/byte entries in the table exactly.
The staged descriptor is 452 bytes with SHA-256
`eeb69910b6d38fa9a194122b13d36272f13bf7cd687eefce851e794d7a34f7be`,
matching the source file. No file has yet been installed into the deterministic
Tend service root; the VM root and user unit remain absent/inactive.
Automatic activation and phone routes remain off.

## First ordinary provisioning attempt (stopped before remote mutation)

The reviewed local proof harness
`/private/tmp/tend-ld10b-proof-provision-9f72ab64.ts` read and validated
the exact packaged artifact bytes. Its real SSH pool resolved OrbStack's
selector identity `tend-ld10b-proof@127.0.0.1`; the deliberate test
machine ID was `brianmeier@tend-ld10b-proof`. Before it could run `id -u`
or touch the VM, the pool refused its local control socket path:
`/private/tmp/tend-ld10b-proof-ssh-control-9f72ab64/<32 hex>.ctl` is
87 bytes, while `CONTROL_PATH_MAXIMUM_BYTES` is 86. This is a harness
path-length error. The attempt stopped without retry or VM service mutation.
The VM loopback relay remains held with zero authenticated homes; automatic
activation stays off.

## Second ordinary provisioning attempt (stopped at transaction lock)

After root review, the harness SSH runtime directory was shortened to
`/private/tmp/tld10b-ssh-9f72`: absent before retry and maximum control path
65 bytes, below the 86-byte bound. One retry revalidated the same packaged
hashes, resolved the OrbStack selector, and proved authenticated VM UID 501,
home `/home/brianmeier`, amd64 architecture, and root/unit absence.
It began ordinary `managedFresh:true` deployment with no home grant authority,
then returned `MachineUnavailable` during `releaseTransactionLock`;
`inspectTransactionLock` at `machine-provisioner.ts:1616` refused the
observed answer. There was no activation attempt.

The first post-failure VM inspection was read-only: the deterministic Tend
root is now mode 0700 and contains only
`managed-fresh-cutover-v1.intent` (145 bytes, mode 0600) and
`provision.gate` (0 bytes, mode 0600). No `provision.lock`, active artifact
directory, or user unit file stands. `systemctl --user show` reported
`LoadState=not-found`, `ActiveState=inactive`, `MainPID=0`.
The partial state is preserved; no cleanup or retry followed this refusal.
The loopback relay remains up with zero authenticated homes.

## Held SSH and exact lock-holder diagnosis

The same pinned `SshConnection.spawnRemote(["/bin/cat"])` held stdin alive
across an independent SSH command, then `releaseStdin()` joined exit 0 with
empty stderr/stdout. That no-file smoke changed no VM file.

Read-only VM prerequisites were present: `flock`, `stat`, `sync`, and
`ln` in `/usr/bin`; `/proc` mounted as procfs. The untouched partial
Tend root's `provision.gate` remained UID 501/mode 0600.

The byte-stable production `HOLD_TRANSACTION_LOCK` was then run through
the pinned production `SshConnection.spawnRemote` against only fresh
scratch directory
`/home/brianmeier/tend-ld10b-proof-lock-1d72e50a` with a new empty
owner-private gate. The captured held SSH argv used
`ServerAliveInterval=5`, `ServerAliveCountMax=4`,
`ConnectTimeout=10`, `BatchMode=yes`, `ControlMaster=no`,
`ControlPath=none`, and alias `tend-ld10b-proof@orb`.
The quoted remote command was 2,407 bytes, SHA-256
`6da45d6f6465550b5d362f8386d86f9bca261720bf808d22091cc6bb2d1e2073`.
It published scratch lock `0123456789abcdef0123456789abcdef 7229 501`,
stayed held, then `releaseStdin()` joined exit 0 with empty stdout/stderr.
Its trap removed the scratch lock, owner link and closing marker; only the
exact gate remained. The gate and now-empty scratch directory were removed
by exact paths and absence was verified. The partial Tend root was not
recovered or retried.

### Inspector and phase trace

The production `INSPECT_TRANSACTION_LOCK` was rendered from its TypeScript
template AST with the imported `ASSERT_EXACT_EMPTY_PROVISION_GATE`
(1,144 bytes; SHA-256
`eedfcc430a3b676ca30bc722272de9c5c5549b955b657d44a59939dde31c6dfd`).
On the untouched partial Tend root with no lock it returned exact
`missing\n`, exit 0, empty stderr. Its gate has hard-link count 1 in
addition to UID 501, mode 0600 and zero size.

Two later production-holder scratch runs returned only `missing\n` from
that inspector while held, never `stale`, malformed or `mine`. Both
holders joined exit 0 on stdin release with empty stderr/stdout, and their
scratch directories retained only the gate after cleanup. Those gates and
directories were removed by exact paths. This differs from the first scratch
run, which did publish a lock; the result is intermittent.

A first diagnostic copy of the holder falsely appeared to fail its procfd
check. Its local `String.replace(before, after)` helper interpreted `$$`
in the replacement text as one literal `$`, corrupting the diagnostic copy
before SSH. That result is **invalid evidence about the production holder**;
the diagnostic scratch fixture was cleaned. No product byte was changed.

One corrected diagnostic copy used
`String.replace(before, () => after)` and a local assertion that both
`/proc/$$/fd/9` and `fd-pid=$$` remained literal. It ran only under fresh
scratch root
`/home/brianmeier/tend-ld10b-proof-lock-fd-correct-0f52a6b3`.
All steps passed: start 81 ms, gate 123 ms, fd open 124 ms, procfd check
168 ms, candidate write 178 ms, candidate sync 223 ms, hard-link
publication 232 ms, root sync 246 ms. The held shell reported PID 8103,
UID 501, and its fd9/gate both had dev:ino `2097229:15510`. While held,
the production inspector returned **`stale\n`**, exit 0. The holder then
released/joined exit 0 and removed its lock/candidate/closing files; its
scratch gate/directory were cleaned.

A final separate scratch run used the **unmodified production**
`HOLD_TRANSACTION_LOCK`. It published lock
`0123456789abcdef0123456789abcdef 8189 501`. Read-only
`/proc/8189/status` showed all four Uid fields as 501. Its
`/proc/8189/cmdline` was 2,397 bytes, SHA-256
`dc0d0d3098a71d85763b7d907e45829d60def84c6267ff94ceafa84828320ae4`;
the production expected NUL-separated argv was 2,385 bytes, SHA-256
`2152b6aa9aba36714a760d63279e651b642156bc2a5fadb7536724f3d4e0d0bf`.
The **first differing byte is offset 0**: actual 47 (`/`), expected 115
(`s`, the first byte of `sh`). No full command line was copied into
evidence. The exact inspector's `stale` answer is correct for this changed
held-process identity. The holder joined exit 0 and its scratch artifacts
were removed by exact paths; the partial Tend root was not touched.

A separate no-file remote shell emitted its first stderr instruction in
103 ms, stayed alive across an independent SSH command, and joined exit 0
after stdin release. Generic remote-shell startup latency is therefore not
the observed failure. OrbStack's SSH proxy changes the holder's actual
argv, which is incompatible with Tend's strict process-identity check.
The VM has no preinstalled `sshd` or Dropbear in PATH or standard
`/usr/sbin`/`/usr/bin` paths. No SSH server package was installed.
Ordinary provisioning and automatic phone activation remain stopped.

## Final held state

Before relay shutdown, Mac and VM loopback `/health` both returned
`{"relay":"tend","homes":0}`. The held relay SSH process was stopped and
joined; Mac `lsof -nP -iTCP:17539 -sTCP:LISTEN` found no listener, and VM
`ss -ltn` listed no listener. The private relay bundle and SQLite fence
files remain in the disposable VM as evidence, with no public route.

The partial deterministic Tend root still contains only its owner-private
`managed-fresh-cutover-v1.intent` and `provision.gate`; no user service or
active artifact was installed. It is preserved pending the VM-only SSH server
decision. No phone key, QR, persistent machine route or automatic activation
was created.

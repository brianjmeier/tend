# AL-07 local Linux provisioner gate — 2026-09-27

Source: `codex/al07-combined-gate` at the commit carrying this file. The test
is `tests/acceptance/remote-daemon-update.gate.ts`. It runs in a disposable
Linux filesystem using the production `createRemoteDaemonProvisioner`. Its
transport executes the production staging, activation, manifest, and custody
shell commands on real Linux files. A fixture supplies SSH, systemd service
observations, and health responses; the health generation is derived from the
active runtime and bundle bytes on disk.

The cached `oven/bun:1.4.2` image was inspected before use (image ID
`sha256:8165c75cee6a4fca90a1229b3db2b3910e7bc99675f7490df5a112085f224d6d`).
It ran with `--network none`, `--platform linux/amd64`, `--rm`, and only a
fresh private `/private/tmp/tend-al07-linux-fixture` mount. No image pull,
package install, daily-driver state, signed credential, or remote host was
used. The container's emulated CPU preflight is supplied by the fixture;
that admission check has its own focused tests.

Result: **3 pass, 0 fail, 59 assertions**. The cases prove that:

1. The selected machine's forward and forced hold precede service stop; the production
   shell stages exact runtime and daemon bytes, publishes the exact manifest,
   and accepts the candidate only after its health reports the expected build
   and artifact generation.
2. A candidate that reports the wrong generation fails deployment while the
   candidate, predecessor directory, and durable start intent remain available
   for recovery. This is fail-forward custody, not a successful rollback to
   old code after a possibly state-writing candidate start.
3. A refused forced hold leaves the old active bytes and running service
   untouched; stop is never issued.

`bun run check-types:core` and `bun run check-deps` pass in the Mac clone. The
gate is Linux-only and skips on macOS, where GNU shell and service assumptions
would make it a false proof.

This gate does **not** yet prove a real daemon's active-turn interruption,
idle-session behavior, committed mail continuity, offline pending/convergence,
or desktop/phone reconnection. It does not run a real systemd user manager,
OpenSSH transport, two compiled daemon bundles, or signed N→N+1 artifacts.
Those remain AL-07 acceptance steps on a disposable Linux service, followed
by the signed public release proof. The daily-driver devbox is still untouched.

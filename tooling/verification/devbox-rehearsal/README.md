# Devbox phone rehearsal

One command walks the managed-machine phone path end to end: the Mac daemon
from source → ssh → a stand-in devbox container on a native x86-64 Docker host
(systemd user service, `systemd-run` phone-only probe) → a local relay → a
scripted phone that pairs and reads the devbox's board through the devbox's
own route.

```sh
bun tooling/verification/devbox-rehearsal/rehearse.ts --docker-host dev-brian
bun tooling/verification/devbox-rehearsal/rehearse.ts --docker-host dev-brian --skip-build
bun tooling/verification/devbox-rehearsal/rehearse.ts --docker-host dev-brian --keep
bun tooling/verification/devbox-rehearsal/rehearse.ts --docker-host dev-brian --pending-phone
```

`--docker-host` is an ssh alias for a native x86-64 Linux host with Docker and
cgroup v2. It is not part of the regular gate. Each stage prints its name and
time. A failure names the stage and prints the Mac daemon log's last relevant
lines, the devbox daemon's log and its journal; it exits 1. The evidence
directory (`/tmp/tend-rehearsal-*`) is kept: Mac state and `daemon.log`, the
ssh config and key, `ssh/commands.log` with every ssh command the daemon ran,
and `ssh/relay-forward.log`.

`--pending-phone` runs two Mac daemons on one state. The first runs with the
devbox cut off from the relay, so its phone-only probe fails and the activation
recovers. The moment that recovery has retired the endpoint key and restarted
the devbox daemon inert, the devbox daemon is frozen and the first Mac daemon
stops: the devbox keeps its activation marker and the Mac its pending ledger
entry. The relay comes back and a second Mac daemon starts on the same state.
It must recover the pending activation and reach the phone, as a Mac that
updates mid-activation must. Phase one's log is kept as `daemon.phase-1.log`.

## What runs

| Piece | Stand-in |
| --- | --- |
| Linux artifacts | `bun run build:sidecar` output in `native/tend-shell/binaries/`, passed with the `--linux-*-path` flags, as a release does |
| Docker host | one ssh master to the alias; every `docker` command runs over it |
| Devbox | `Dockerfile`: Ubuntu 24.04 (systemd 255.4, as on the devbox), systemd as PID 1 in a private cgroup namespace, user `rehearsal` with linger, sshd, `curl`, `tmux`. Its sshd is published on the host's `127.0.0.1` only |
| SSH | a generated key and a private `Host tend-rehearsal-devbox 127.0.0.1` config that jumps through the alias (a restarted Mac daemon reaches the devbox by its machine id, `rehearsal@127.0.0.1`); an `ssh` wrapper first on the daemon's PATH passes `-F` (Tend runs `ssh` by name; `~/.ssh` is only read) |
| Relay | the Bun relay (`apps/relay/relay.ts`) in process on the Mac's `127.0.0.1`; an `ssh -R` into the container's sshd puts the same loopback port inside the devbox, since a `ws://` relay must be loopback |
| Mac daemon | `daemon-sidecar.ts` with state, stations, `HOME` and `TMPDIR` under the evidence directory, `TEND_RELAY_URL` on the local relay |
| Phone | `phone.ts`: `devices.pair` over the socket, the sealed line (`seal-client.ts`), `/v1/pair`, a session per route, `/v1/lines`, then the machine route's `/v1/board/stream` |

The image and container are named `tend-rehearsal-<run id>` and are removed at
the end, on failure too, unless `--keep`.

## Why not Docker on the Mac

Docker on Apple Silicon runs an x86-64 container under Rosetta, which reports
`/proc/<pid>/cmdline` with the executable's path before `argv[0]`. Tend proves
its provision lock holder and its daemons by exact argv, so nothing past the
lock can pass there. The devbox stage checks this first and stops with that
sentence.

## What it does not cover

IAP ssh to the devbox as a managed machine (the jump uses it, Tend's own
connection does not), the production relay (a Cloudflare Worker), and the
signed phone app with its native door, cookie jar and webview.

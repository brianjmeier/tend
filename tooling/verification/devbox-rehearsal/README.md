# Devbox phone rehearsal

One command walks the managed-machine phone path end to end on this computer:
Mac daemon from source → ssh → a stand-in devbox (systemd user service,
`systemd-run` phone-only probe) → a local relay → a scripted phone that pairs
and reads the devbox's board through the devbox's own route.

```sh
bun tooling/verification/devbox-rehearsal/rehearse.ts            # build artifacts, then rehearse
bun tooling/verification/devbox-rehearsal/rehearse.ts --skip-build
bun tooling/verification/devbox-rehearsal/rehearse.ts --keep     # leave the container running
```

It needs Docker and is not part of the regular gate. Each stage prints its
name and time. A failure names the stage and prints the Mac daemon log's last
relevant lines, the devbox daemon's log and its journal; it exits 1. The
evidence directory (`/private/tmp/tend-devbox-rehearsal-*`) is kept: Mac
state and `daemon.log`, the ssh config, key, and `ssh/commands.log` with every
ssh command the daemon ran.

## What runs

| Piece | Stand-in |
| --- | --- |
| Linux artifacts | `bun run build:sidecar` output in `native/tend-shell/binaries/`, passed with the `--linux-*-path` flags, as a release does |
| Devbox | `Dockerfile`: Ubuntu 24.04 (systemd 255.4, as on the devbox), x86-64, systemd as PID 1, user `rehearsal` with linger, sshd, `curl`, `tmux` |
| SSH | a generated key and a private `Host tend-rehearsal-devbox` config; an `ssh` wrapper first on the daemon's PATH passes `-F` (Tend runs `ssh` by name; `~/.ssh` is untouched) |
| Relay | the Bun relay (`apps/relay/relay.ts`) in process on `127.0.0.1`; inside the devbox `socat` carries the same loopback port to the Mac, since a `ws://` relay must be loopback |
| Mac daemon | `daemon-sidecar.ts` with state, stations, `HOME` and `TMPDIR` under the evidence directory, `TEND_RELAY_URL` on the local relay |
| Phone | `phone.ts`: `devices.pair` over the socket, the sealed line (`seal-client.ts`), `/v1/pair`, a session per route, `/v1/lines`, then the machine route's `/v1/board/stream` |

## Where it stops on Apple Silicon

Docker on an arm64 Mac runs the x86-64 devbox under Rosetta, which reports
`/proc/<pid>/cmdline` with the executable's path before `argv[0]`
(`/usr/bin/sleep sleep 30`). Tend proves its provision lock holder and its
daemons by exact argv, so the deploy cannot take its lock there. The devbox
stage checks this first and stops with that sentence. The rehearsal needs a
native x86-64 Linux Docker host, or a full-system x86-64 VM in place of the
container.

## What it does not cover

IAP ssh to the real devbox, the production relay (a Cloudflare Worker), and
the signed phone app with its native door, cookie jar and webview.

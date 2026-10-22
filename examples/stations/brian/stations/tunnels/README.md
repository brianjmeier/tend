# Tunnels

An always-local Tend station that forwards devbox ports to this Mac. It wraps
`brian-setup/scripts/tunnel` (installed as `~/.local/bin/tunnel`), which holds
one background `ssh -L <port>:localhost:<port>` per port through the GCP IAP
proxy. A tunnel that is up makes `http://localhost:<port>` on the Mac reach
the devbox's `<port>`.

It runs on the Mac only (`machine: local(...)`): the script needs gcloud, IAP
and `~/.ssh/google_compute_engine`, and the whole point is a listener on this
machine. It is installed like every other station here — `bootstrap-machine.sh`
links `stations/tunnels` into `~/.config/tend/stations/tunnels` — and is the
same in the Work and Personal profiles.

The source is four files: `tunnel-script.ts` runs the script (open, stop,
list, and the two variables it needs), `devbox-mailbox.ts` takes and reads
the devbox mailbox, `ssh-config.ts` finds the ssh user `~/.ssh/config` names
for the devbox, and `controller.ts` is the loop that serves the mailbox
through the script and keeps what each request became.

## Actions (Brian, from the Tunnels region or `tend call`)

- `actions.tunnels.open` `{ port }` — `tunnel <port>`; answers with the URL.
- `actions.tunnels.close` `{ port }` — `tunnel stop <port>`.
- `actions.tunnels.list` `{}` — `tunnel ls`.

The port is validated (integer 1024–65535) before anything is spawned. All
three are `access: "user"`; the loop (every 60 s) runs `tunnel ls` and draws
what is up.

## How a devbox Worker asks for a port

A Worker whose conversation is hosted by the devbox daemon cannot see this
station's actions: its `tend` tool catalogue is the devbox daemon's own, and
action routing across machines runs one way, Mac → devbox. So Workers (hosted
on the devbox) carries two actions, `requestTunnel { port }` and
`releaseTunnel { port }` (`lib/tunnel-requests.ts`), each appending one line —
`open 3000` / `close 3000` — to `~/.local/state/tend-tunnels/requests` on the
devbox and answering "Requested. The tunnels station on Brian's Mac serves the
mailbox within 60 s." This loop takes the mailbox on its next tick (over
`ssh dev-example`), opens or closes each port, and records the outcome under
"Devbox requests" in the region. The Worker has no way to read that outcome
itself.

Fallback without the station (or from any devbox shell):

```sh
mkdir -p ~/.local/state/tend-tunnels && echo 3000 >> ~/.local/state/tend-tunnels/requests
```

One line per request: `<port>`, `open <port>` or `close <port>`.

If the mailbox read fails (gcloud login expired, devbox down) the loop backs
off for ten minutes and says so in the region; `list`/`open` from the Mac keep
working meanwhile.

A Mac-hosted agent (Personal profile, or any conversation the local daemon
hosts) is closer: give the action `access: "all"` and it appears in that
agent's catalogue as `actions.tunnels.open`.

## Environment

The tunnel script reads `WORK_HOST` and `WORK_USER` (and optionally
`WORK_ZONE`, `WORK_GCP_PROJECT`) from the environment of the process that runs
it — here, the Tend daemon. Start the daemon from a shell that exports them
(`~/.zshrc` does), or `open` refuses naming the missing variable.

- `TEND_TUNNEL_SCRIPT` — the script's path (default `~/.local/bin/tunnel`).
- `TEND_TUNNELS_REMOTE_HOST` — the ssh alias the loop polls (default: `EXAMPLE_REMOTE_HOST` in `example-settings.ts`, `dev-example` here).

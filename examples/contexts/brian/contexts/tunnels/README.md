# Tunnels

An always-local Tend context that forwards devbox ports to this Mac. It wraps
`brian-setup/scripts/tunnel` (installed as `~/.local/bin/tunnel`), which holds
one background `ssh -L <port>:localhost:<port>` per port through the GCP IAP
proxy. A tunnel that is up makes `http://localhost:<port>` on the Mac reach
the devbox's `<port>`.

It runs on the Mac only (`machine: local(...)`): the script needs gcloud, IAP
and `~/.ssh/google_compute_engine`, and the whole point is a listener on this
machine. It is installed like every other context here — `bootstrap-machine.sh`
links `contexts/tunnels` into `~/.config/tend/contexts/tunnels` — and is the
same in the Work and Personal profiles.

## Actions (Brian, from the Tunnels region or `tend call`)

- `actions.tunnels.open` `{ port }` — `tunnel <port>`; answers with the URL.
- `actions.tunnels.close` `{ port }` — `tunnel stop <port>`.
- `actions.tunnels.list` `{}` — `tunnel ls`.

The port is validated (integer 1024–65535) before anything is spawned. All
three are `access: "user"`; the loop (every 60 s) runs `tunnel ls` and draws
what is up.

## How a devbox Worker asks for a port

A Worker whose conversation is hosted by the devbox daemon cannot see this
context's actions: its `tend` tool catalogue is the devbox daemon's own
(`tools` → `hosting.actionTools`), and the devbox daemon hosts only the
contexts pushed to it. Action routing across machines runs one way,
Mac → devbox (`remote-routing.ts`: "User-call routing at the reading
daemon"). So the sibling `tunnel-requests` context is hosted on the devbox
(`machine: ssh({ host: "dev-example" })`) with `access: "all"` actions, and a
Worker's call is one `tend` tool invocation:

```json
{ "command": "actions.tunnel-requests.open", "input": { "port": 3000 } }
```

(`actions.tunnel-requests.close { port }` for the reverse.) The action
appends `open 3000` to `~/.local/state/tend-tunnels/requests` on the devbox
and answers "Requested. The tunnels context on Brian's Mac serves the mailbox
within 60 s; then open http://localhost:3000 on the Mac." The Mac's Tunnels
loop takes the mailbox on its next tick (over `ssh dev-example`), opens or
closes each port, and records the outcome under "Devbox requests" in the
region. The Worker has no way to read that outcome itself.

Fallback without the context (or from any devbox shell):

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
- `TEND_TUNNELS_REMOTE_HOST` — the ssh alias the loop polls (default `dev-example`).

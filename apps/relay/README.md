# Tend relay

How the Tend app reaches a computer from anywhere. The daemon dials **out**
to this relay and stays connected. The app opens a sealed WebSocket pipe;
the relay forwards its encrypted frames. No inbound relay connection is needed
on the computer.

The seal uses P-256 ECDHE against the daemon's static key, pinned by the
fingerprint in the pairing QR, and AES-256-GCM per direction. The relay cannot
read the app's station, conversation or API payloads. It can see endpoint
identifiers, authentication controls, connection addresses, timing and frame
sizes. Ownership fences and abuse-control records are separate from these
sealed payloads; see the host configuration below.

## Doors

- `wss://<relay>/hosts` — a daemon authenticates with
  `{"t":"auth","hostId","secret"}` and receives
  `{"t":"hello","origin","base"}`. The base identifies its pipe URL; it
  does not expose a browser application. An unauthenticated connection is
  silent for five seconds, then a socket that never sent authentication is
  closed `4401 auth first`. The first complete, structurally valid `auth`
  or `machine-auth` frame cancels that budget and replaces it with a
  ten-second active authentication budget; arbitrary bytes, malformed
  frames and repeated messages never extend either, and at most 64 active
  operations run relay-wide. An operation that outlives its budget is
  closed with `4409` and a specific reason, never `auth first`, and the
  daemon redials on its bounded ladder rather than at once. The Cloudflare
  Worker persists each pending deadline on the socket and alarms for the
  earliest, so a hibernating object still expires it; an adopted or
  authenticated socket is never expired by a late alarm. Every daemon link
  sends an application `ping`
  30 seconds after `hello`; a missing acknowledgement for 10 seconds retires
  and redials the carrier. Bun also sends protocol pings and drops silent homes.
- `wss://<relay>/h/<hostId>/pipe` — an app's sealed pipe. The relay sends
  `{"t":"pipe-open","id"}` to the daemon and forwards binary frames in both
  directions under that id. Either end closes it with `pipe-close`; a daemon
  can include a close code and reason. Text frames are refused (4400), an
  unavailable home closes the pipe (4502), and a 33rd concurrent pipe is
  refused (4429).
- With `TEND_RELAY_DOMAIN` and a wildcard certificate, the corresponding
  subdomain pipe is `wss://<hostId>.<domain>/pipe`.
- The hosts socket also accepts `machine-auth` for an already enrolled
  installation/machine tuple. Its sealed pipe is
  `/i/<installationId>/m/<machineRouteId>/pipe`.
- `POST /_tend/v1/machine-enroll` — activation control plane. An exact live
  home authorizes an opaque machine-secret digest. This bounded, no-CORS
  endpoint does not accept a raw machine secret.
- `POST /pair-lookup` — pairing-code lookup for the launcher, described below.
- `/health` — relay health, without contacting a daemon.

Browser page and plaintext daemon API routes are removed. Opening a former
browser page shows only instructions to install the Tend app and scan its
pairing QR. It does not load a daemon's page, assets or conversation.
`ALLOWED_HOMES` restricts daemon authentication to a comma-separated list of
host ids; empty or absent accepts any home. It never grants browser access.

## Choose a host

The relay is one program (`relay-core.ts`) with three shipped hosts, the way
a station chooses `zellij` or `tmux`: pick one, deploy it with one command,
paste its `wss://…/hosts` URL into Settings › Connections, and the daemon dials it.
A phone or a home cannot tell the hosts apart — `relay-suite.ts` runs the same
expectations against each — so the choice is about cost, reach and whose
metadata log the relay lives in.

| Host | Runs where | Cost | One command | Then paste |
| --- | --- | --- | --- | --- |
| **Cloudflare Worker** (`worker.ts`) | Cloudflare's edge, one Durable Object | Free plan is enough | `cd apps/relay && bunx wrangler deploy` (after `bunx wrangler login` once) | `wss://tend-relay.<account>.workers.dev/hosts` |
| **Bun on Fly.io** (`relay-entry.ts`, `Dockerfile`) | One small always-on machine | About $2–5 a month | `fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile` (after the one-time `fly apps create` and `fly volumes create` below) | `wss://tend-relay.fly.dev/hosts` |
| **Bun on a machine of your own** (`relay-entry.ts`) | A home server, a LAN box, a Tailscale node, any container host | Nothing | `apps/relay/run-local.sh` (or `bun run relay:local` from the root) | `ws://<address>:7430/hosts` on a LAN or tailnet; `wss://` behind your own TLS |

The app's built-in default is the Worker on the Tend account
(`DEFAULT_RELAY_URL` in `apps/daemon/src/phone/relay-link.ts`). Clearing the
Settings field returns to it. Nothing else to configure: the desktop mints its
home id and secret at first run, the phone scans the QR.

### What the relay can and cannot see

Every door the relay offers is a sealed pipe: the hosts socket a daemon
authenticates on, the `/h/<hostId>/pipe` and machine pipes it forwards, and
the machine-enrollment and pairing-lookup controls. The browser page door was
removed (LD-07, #186), so **the relay reads no door**: application requests,
responses, station views and conversations travel inside the P-256/AES-GCM
seal the phone pins from the QR. What the relay does see, and what its host
may retain, is metadata: home and machine route identifiers, authentication
outcomes, connection addresses, timing and frame sizes, the opaque ownership
fences and the hashed abuse window. On the Worker host `wrangler.toml` enables
Workers observability, so Cloudflare keeps request logs and metrics for that
metadata on the account that deployed it. On Fly the same lives in the
machine's logs. On your own machine it is yours. Choose the host whose
operator you trust with that.

### Cloudflare Workers

One Durable Object holds every home's socket through the Hibernation API:
while nothing is in flight the object sleeps and is not billed, the sockets
stay connected at Cloudflare's edge, and a phone's next request wakes it. On
the Workers Free plan Durable Objects are included (SQLite-backed only, which
`wrangler.toml` declares): 100,000 requests/day, 13,000 GB-s/day, and 5 GB
storage (Tend stores only opaque ownership fences and a bounded hashed abuse
window); incoming WebSocket messages count 20:1 against requests; a
hibernating object incurs no duration. Limits that matter here: 32 MiB per
received WebSocket message, 30 s CPU per request (streaming waits are not
CPU). Sources: developers.cloudflare.com/durable-objects/platform/pricing,
/platform/limits, /best-practices/websockets.

```
cd tend/apps/relay
bunx wrangler login          # once: a Cloudflare account, free plan is enough
bun run deploy:worker        # prints https://tend-relay.<account>.workers.dev
```

`deploy:worker` is `wrangler deploy --var TEND_RELAY_BUILD:$(git rev-parse --short HEAD)`:
the relay's hello says `<version>+<commit>`, and the daemon shows and logs
it at link-up, so a Settings › Phone glance tells the deploy just pushed
from one three weeks old on the same version. A plain `wrangler deploy`
works and says the version alone.

Pin the Worker to known homes by adding its comma-separated ids as a variable
(`ALLOWED_HOMES = "<id>,<id>"`; empty accepts any):

```toml
# wrangler.toml
[vars]
ALLOWED_HOMES = "<id>,<id>"
```

Then point the daemon at it: paste `wss://tend-relay.<account>.workers.dev/hosts`
into Settings › Connections, or for a developer `TEND_RELAY_URL=…` in the daemon's
environment or that URL in `<state directory>/relay.url`. The `*.workers.dev`
hostname is the unfriendly, internal one — never the product's landing domain.

The Worker does not send relay-initiated WebSocket protocol pings. Shared
application `ping` / `pong` controls provide bounded half-open detection and
redial on both hosts. Sealed pipe closure is propagated to the other end.
Worker runtime tests remain necessary; core tests alone do not establish
production hibernation or recovery behavior.

### Fly.io, or any container host

```
cd tend                            # repository root is the Docker build station
fly apps create tend-relay         # first time only; fly.toml already exists
fly volumes create tend_relay_data --app tend-relay --region gru --size 1  # first time only
fly secrets set 'ALLOWED_HOMES=<id>,<id>' --app tend-relay  # optional; empty accepts any
fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile \
  --build-arg TEND_RELAY_BUILD=$(git rev-parse --short HEAD)
```

The build argument stamps the image the way `deploy:worker` stamps the
Worker; `docker build` takes the same `--build-arg`.

Fly is one worked example of hosting the Bun build; `bun run relay-entry.ts`
runs the same program on any machine with Bun, and the `Dockerfile` on any
container host. The mounted volume stores only the opaque machine-fence
SQLite registry used by authenticated remote activation. Omitting
`TEND_RELAY_MACHINE_FENCE_PATH` keeps a relay legacy-only: the sealed
`/h/<hostId>/pipe` route continues to work and the private
machine-enrollment endpoint returns 503.

For another container host, build from the repository root:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
```

The image preserves `apps/relay/` and its shared `packages/protocol/src/`
imports. The Dockerfile's adjacent ignore file limits the build station to
those TypeScript sources and the relay package manifest.

### A machine of your own: LAN, home server, Tailscale

`apps/relay/run-local.sh` (or `bun run relay:local` at the repository root)
serves the relay on port 7430, bound to every interface, and prints the URL
to paste. It picks the machine's first LAN address on macOS and Linux;
override it with `TEND_RELAY_ADDRESS`, and the port with `PORT`.

- **Same LAN.** Run it on any always-on box. Paste
  `ws://<lan address>:7430/hosts` into Settings › Connections on the desktop. The
  phone reaches the same relay when it is on that network; away from it, the
  phone's direct LAN line to the daemon is unavailable too, so a LAN-only
  relay is for a home that never leaves.
- **Tailscale (or any private network).** Run it on a node of the tailnet with
  `TEND_RELAY_ADDRESS="$(tailscale ip -4)" apps/relay/run-local.sh`, and paste
  `ws://<tailscale ip>:7430/hosts`. Every device on the tailnet — the desktop,
  the phone with Tailscale installed, a remote machine — reaches the relay
  from anywhere, and nothing is exposed to the public internet. Tailscale
  encrypts the transport between nodes; the Tend seal still sits inside it.
- **Public, behind your own TLS.** Put a reverse proxy that speaks WebSocket
  (Caddy, nginx) in front of port 7430, set
  `TEND_RELAY_PUBLIC_URL=https://relay.example.com`, and paste
  `wss://relay.example.com/hosts`. The pairing key path needs `https`, so a
  plain `ws://` relay pairs only over a private network.

The local host keeps machine-fence state in SQLite when
`TEND_RELAY_MACHINE_FENCE_PATH` is set, exactly as Fly does; without it the
relay is legacy-only as above. Stop it with Ctrl-C; it drains its sockets.

## Tests

`bun test` in this directory — a fake home and a fake phone through the real
relay: `relay.test.ts` in process under Bun, `worker.test.ts` against the
Worker under `wrangler dev` (local workerd, no account; it starts wrangler
itself, or uses `TEND_RELAY_TEST_URL` when one is already running).

## Finding a home from a code (`/pair-lookup`)

The native launcher pairs only by scanning the desktop QR, which supplies the
home route and its trusted seal fingerprint. A saved trusted line reopens
directly. Code lookup remains a compatibility control; it supplies routing,
never a trusted fingerprint. Each home tells the relay its **live code as a
SHA-256 digest** over the hosts socket (`{"t":"code","digest",…}` — the relay
stores the digest, not the code). The lookup request itself sends the typed
code to the relay; `POST /pair-lookup {"code":"XXXX-XXXX"}` answers
`{"home":"<hostId>"}`, `404 code-unknown`, or `429` after five tries from one
address in ten minutes. It is the one route answered with CORS (`*`) — the
launcher's page is another origin. The daemon still judges the code itself at
`/v1/pair`; the lookup only says where to knock.

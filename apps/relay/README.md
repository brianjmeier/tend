# Tend relay

How the Tend app reaches a computer from anywhere. Every endpoint (a home or a
machine) dials **out** to this relay and stays connected. The app opens a sealed
WebSocket pipe; the relay forwards its encrypted frames. No inbound relay
connection is needed on the computer.

The seal uses P-256 ECDHE against the endpoint's static key, pinned by the
fingerprint in the pairing QR, and AES-256-GCM per direction. The relay cannot
read the app's station, conversation or API payloads. It can see route
identifiers, claim controls, connection addresses, timing and frame sizes. It
keeps no reusable secret.

## The route

A route is its endpoint's own key. Its id is the base32 SHA-256 of that key, so
a route names only the key that owns it. Each endpoint holds its own route: the
relay keeps one Durable Object per route on Cloudflare and one in-memory door
per route under Bun.

## Doors

- `wss://<relay>/r/<route>/endpoint` — an endpoint's control channel. The relay
  challenges it with a nonce; the endpoint answers with a signed claim and
  receives `{"t":"hello","origin","base","version","doors"}`. A claim that does
  not own the route is refused (4403); a claim that takes too long is refused
  (4409); a newer claim replaces the standing one (4410).
- `wss://<relay>/r/<route>/pipe` — an app's sealed pipe. The relay sends
  `{"t":"pipe-open","id"}` to the endpoint and forwards binary frames in both
  directions under that id. Either end closes it with `pipe-close`; text frames
  are refused (4400), a route with no endpoint closes the pipe (4502), and a
  33rd concurrent pipe is refused (4429).
- `https://<relay>/r/<route>` — browser guidance only: install the Tend app and
  scan its pairing QR. It forwards no application request.
- `/health` (and `/`) — relay health: the Worker answers `{"relay":"tend"}`;
  the Bun program adds its live route count,
  `{"relay":"tend","routes":<count>}`. Neither contacts an endpoint.

Opening a former browser page shows only instructions to install the Tend app
and scan its pairing QR. Public pairing lookup is gone; there is no code-to-home
lookup or CORS pairing route.

## Choose a host

The relay is one route core (`route-relay-core.ts`) with two shipped runtimes:
the Cloudflare Worker and Bun. Pick one, deploy it, and point the daemon at its
origin.

| Host | Runs where | Cost | One command | Then point the daemon at |
| --- | --- | --- | --- | --- |
| **Cloudflare Worker** (`route-worker.ts`, `wrangler.toml`) | Cloudflare's edge, one Durable Object per route | Free plan is enough | `cd apps/relay && bunx wrangler deploy` (after `bunx wrangler login` once) | `wss://tend-door.<account>.workers.dev` |
| **Bun on Fly.io** (`relay-entry.ts`, `Dockerfile`) | One small always-on machine | About $2–5 a month | `fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile` | `wss://tend-relay.fly.dev` |
| **Bun on a machine of your own** (`relay-entry.ts`) | A home server, a LAN box, a Tailscale node, any container host | Nothing | `apps/relay/run-local.sh` (or `bun run relay:local` from the root) | `ws://<address>:7430` on a LAN or tailnet; `wss://` behind your own TLS |

The app's built-in default is the Worker on the Tend account
(`DEFAULT_RELAY_URL` in `apps/daemon/src/phone/relay-link.ts`). Clearing the
Settings field returns to it. The desktop mints a route key at first run; the
phone scans the QR.

### What the relay can and cannot see

The endpoint door authenticates a route by its key; the `/r/<route>/pipe` door
carries sealed frames. Application requests, responses, station views and
conversations travel inside the P-256/AES-GCM seal the phone pins from the QR.
What the relay does see, and what its host may retain, is metadata: route
identifiers, claim outcomes, connection addresses, timing and frame sizes. On
the Worker host `wrangler.toml` enables Workers observability, so Cloudflare
keeps request logs and metrics for that metadata on the account that deployed
it. On Fly the same lives in the machine's logs. On your own machine it is
yours. Choose the host whose operator you trust with that.

### Cloudflare Workers

One Durable Object per route holds its endpoint's socket through the Hibernation
API: while nothing is in flight the object sleeps and is not billed, the sockets
stay connected at Cloudflare's edge, and a phone's next request wakes it. On the
Workers Free plan Durable Objects are included (SQLite-backed, which
`wrangler.toml` declares): 100,000 requests/day, 13,000 GB-s/day, and 5 GB
storage; incoming WebSocket messages count 20:1 against requests; a hibernating
object incurs no duration. Limits that matter here: 32 MiB per received
WebSocket message, 30 s CPU per request (streaming waits are not CPU). Sources:
developers.cloudflare.com/durable-objects/platform/pricing, /platform/limits,
/best-practices/websockets.

```
cd tend/apps/relay
bunx wrangler login          # once: a Cloudflare account, free plan is enough
bun run deploy:worker        # prints https://tend-door.<account>.workers.dev
```

`deploy:worker` is `wrangler deploy --var TEND_RELAY_BUILD:$(git rev-parse --short HEAD)`:
the relay's hello says `<version>+<commit>`, and the daemon shows and logs it at
link-up, so a Settings › Phone glance tells the deploy just pushed from one
three weeks old on the same version. A plain `wrangler deploy` works and says
the version alone.

Then point the daemon at it: paste the origin into Settings › Connections, or
for a developer set `TEND_RELAY_URL=…` in the daemon's environment or that URL
in `<state directory>/relay.url`.

The Worker does not send relay-initiated WebSocket protocol pings. Shared
application `ping` / `pong` controls provide bounded half-open detection and
redial on both hosts. Sealed pipe closure is propagated to the other end. Worker
runtime tests remain necessary; core tests alone do not establish production
hibernation or recovery behavior.

### Fly.io, or any container host

```
cd tend                            # repository root is the Docker build station
fly apps create tend-relay         # first time only; fly.toml already exists
fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile \
  --build-arg TEND_RELAY_BUILD=$(git rev-parse --short HEAD)
```

The build argument stamps the image the way `deploy:worker` stamps the Worker;
`docker build` takes the same `--build-arg`.

Fly is one worked example of hosting the Bun build; `bun run relay-entry.ts`
runs the same program on any machine with Bun, and the `Dockerfile` on any
container host. The Bun program reads `PORT`, `TEND_RELAY_BIND`,
`TEND_RELAY_PUBLIC_URL` and `TEND_RELAY_BUILD`; it binds the real clock, timers,
randomness and sleep. `TEND_RELAY_PUBLIC_URL` names the origin in the hello
(default: derived from the request). A relay behind a proxy that rewrites
`Host` must set `TEND_RELAY_PUBLIC_URL`: claims are then bound to its host.
Without it the relay binds claims to the `Host` the endpoint dialled. The
Cloudflare Worker requires `TEND_RELAY_PUBLIC_URL`, which `wrangler.toml` sets
to its `workers.dev` origin, and still checks route claims against the request
`Host`, while a self-hosted Bun relay with `TEND_RELAY_PUBLIC_URL` checks
against that configured public host.

For another container host, build from the repository root:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
```

The image preserves `apps/relay/` and its shared `packages/protocol/src/`
imports. The Dockerfile's adjacent ignore file limits the build station to those
TypeScript sources and the relay package manifest.

### A machine of your own: LAN, home server, Tailscale

`apps/relay/run-local.sh` (or `bun run relay:local` at the repository root)
serves the relay on port 7430, bound to every interface, and prints the URL to
paste. It picks the machine's first LAN address on macOS and Linux; override it
with `TEND_RELAY_ADDRESS`, and the port with `PORT`.

- **Same LAN.** Run it on any always-on box. The phone reaches the same relay
  when it is on that network; away from it, the phone's direct LAN line to the
  daemon is unavailable too, so a LAN-only relay is for a home that never
  leaves.
- **Tailscale (or any private network).** Run it on a node of the tailnet with
  `TEND_RELAY_ADDRESS="$(tailscale ip -4)" apps/relay/run-local.sh`. Every device
  on the tailnet reaches the relay from anywhere, and nothing is exposed to the
  public internet. Tailscale encrypts the transport between nodes; the Tend seal
  still sits inside it.
- **Public, behind your own TLS.** Put a reverse proxy that speaks WebSocket
  (Caddy, nginx) in front of port 7430, set
  `TEND_RELAY_PUBLIC_URL=https://relay.example.com`. The pairing key path needs
  `https`, so a plain `ws://` relay pairs only over a private network.

Stop it with Ctrl-C; it drains its sockets.

## Tests

`bun test` in this directory — a fake endpoint and a fake phone through the real
relay: `route-relay.test.ts` in process under Bun, `route-worker.test.ts`
against the Worker under `wrangler dev` (local workerd, no account; it starts
wrangler itself, or uses `TEND_ROUTE_WORKER_TEST_URL` when one is already
running).

## Pairing on a shared relay

Only a trusted Tend installation on a Mac or Linux computer shows the pairing
QR. It names that installation's route and its seal fingerprint. The bundled
phone launcher scans that complete QR and opens the pinned native door before
its page can create a key. A machine route cannot mint a pairing code or serve
`/v1/pair`. There is no global code-to-home lookup or CORS pairing route. The
home gateway also keeps the code digest off the relay's control channel.

Any number of endpoints share the relay: each authenticates the route its key
owns, and its sealed pipe is keyed by that route. A public pipe URL identifies
where to send opaque frames, but it does not grant a phone session.

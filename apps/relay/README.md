# Tend relay

How the Tend app reaches a computer from anywhere. The daemon dials **out**
to this relay and stays connected. The app opens a sealed WebSocket pipe;
the relay forwards its encrypted frames. No inbound relay connection is needed
on the computer.

The seal uses P-256 ECDHE against the daemon's static key, pinned by the
fingerprint in the pairing QR, and AES-256-GCM per direction. The relay cannot
read the app's context, conversation or API payloads. It can see endpoint
identifiers, authentication controls, connection addresses, timing and frame
sizes. Ownership fences and abuse-control records are separate from these
sealed payloads; see the host configuration below.

## Doors

- `wss://<relay>/hosts` — a daemon authenticates with
  `{"t":"auth","hostId","secret"}` and receives
  `{"t":"hello","origin","base"}`. The base identifies its pipe URL; it
  does not expose a browser application. An unauthenticated connection has a
  five-second grace period. Every daemon link sends an application `ping`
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

## Deploy once — two homes for the same relay

The relay is one program in two runtimes; a phone or a home cannot tell
them apart (`relay-suite.ts` runs the same expectations against both).

**Cloudflare Workers — free.** One Durable Object holds every home's
socket through the Hibernation API: while nothing is in flight the object
sleeps and is not billed, the sockets stay connected at Cloudflare's edge,
and a phone's next request wakes it. On the Workers Free plan Durable
Objects are included (SQLite-backed only, which `wrangler.toml` declares):
100,000 requests/day, 13,000 GB-s/day, and 5 GB storage (Tend stores only
opaque ownership fences and a bounded hashed abuse window); incoming WebSocket
messages count 20:1 against requests; a
hibernating object incurs no duration. Limits that matter here: 32 MiB per
received WebSocket message, 30 s CPU per request (streaming waits are not
CPU). Sources: developers.cloudflare.com/durable-objects/platform/pricing,
/platform/limits, /best-practices/websockets.

```
cd tend/apps/relay
bunx wrangler login          # once: a Cloudflare account, free plan is enough
bunx wrangler deploy         # prints https://tend-relay.<account>.workers.dev
```

Pin the Worker to known homes by adding its comma-separated ids as a variable
(`ALLOWED_HOMES = "<id>,<id>"`; empty accepts any):

```toml
# wrangler.toml
[vars]
ALLOWED_HOMES = "<id>,<id>"
```

Then point the daemon at it: `TEND_RELAY_URL=wss://tend-relay.<account>.workers.dev/hosts`
in its environment, or that URL in `<state directory>/relay.url`. The
`*.workers.dev` hostname is the unfriendly, internal one — never the
product's landing domain.

**Fly.io — paid (about $2–5 a month for the smallest always-on machine).**
```
cd tend                            # repository root is the Docker build context
fly apps create tend-relay         # first time only; fly.toml already exists
fly volumes create tend_relay_data --app tend-relay --region gru --size 1  # first time only
fly secrets set 'ALLOWED_HOMES=<id>,<id>' --app tend-relay  # optional; empty accepts any
fly deploy --config apps/relay/fly.toml --dockerfile apps/relay/Dockerfile
```
Fly is one worked example of hosting the Bun build; `bun run relay-entry.ts`
runs the same program on any machine with Bun, and the `Dockerfile` on any
container host. The daemon's built-in default is the Worker
(`wss://tend-relay.tend-relay.workers.dev/hosts`, `DEFAULT_RELAY_URL` in
`apps/daemon/src/phone/relay-link.ts`); Settings › Connections › Relay dials any other. Nothing else
to configure — the desktop mints its home id and secret at first run, the
phone scans the QR. The mounted volume stores only the opaque machine-fence
SQLite registry used by authenticated remote activation. Omitting
`TEND_RELAY_MACHINE_FENCE_PATH` keeps a local/dev relay legacy-only: the sealed `/h/<hostId>/pipe` route
continues to work and the private machine-enrollment endpoint returns 503.

For another container host, build from the repository root:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
```

The image preserves `apps/relay/` and its shared `packages/protocol/src/`
imports. The Dockerfile's adjacent ignore file limits the build context to
those TypeScript sources and the relay package manifest.

The Worker does not send relay-initiated WebSocket protocol pings. Shared
application `ping` / `pong` controls provide bounded half-open detection and
redial on both hosts. Sealed pipe closure is propagated to the other end.
Worker runtime tests remain necessary; core tests alone do not establish
production hibernation or recovery behavior.

## Local

`apps/relay/run-local.sh` serves plain http on the LAN address (port 7430).
Point a daemon at it with `TEND_RELAY_URL=ws://<address>:7430/hosts` or by
writing that URL into `<state directory>/relay.url`.

## Tests

`bun test` in this directory — a fake home and a fake phone through the real
relay: `relay.test.ts` in process under Bun, `worker.test.ts` against the
Worker under `wrangler dev` (local workerd, no account; it starts wrangler
itself, or uses `TEND_RELAY_TEST_URL` when one is already running).

## Finding a home from a code (`/pair-lookup`)

The launcher never shows a URL: a person scans or types the pairing code, and
the relay says whose it is. Each home tells the relay its **live code as a
SHA-256 digest** over the hosts socket (`{"t":"code","digest",…}` — the relay
stores the digest, not the code). The lookup request itself sends the typed
code to the relay; `POST /pair-lookup {"code":"XXXX-XXXX"}` answers
`{"home":"<hostId>"}`, `404 code-unknown`, or `429` after five tries from one
address in ten minutes. It is the one route answered with CORS (`*`) — the
launcher's page is another origin. The daemon still judges the code itself at
`/v1/pair`; the lookup only says where to knock.

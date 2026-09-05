# Tend relay

How a phone reaches a Mac's Tend from anywhere. The Mac's daemon dials **out**
to this relay and stays connected; the phone talks plain HTTPS to the relay,
which carries each request down that socket and streams the answer back.
Nothing is ever open inbound on the Mac. A legacy local home is known only
while connected; its id (26 characters the daemon minted) is the routing key
and the only thing a local phone URL carries. The relay durably stores only
opaque ownership fences for explicitly enrolled remote machines—never context,
conversation, procedure, or phone data.

Trust, on the page doors: TLS ends at the relay, so the relay sees the bytes
it carries — the same posture as Claude Code's and Codex's remote links.

Trust, on the pipe door (2026-09-03): none needed. A phone opens
`wss://<relay>/h/<hostId>/pipe`, the relay tells the home `pipe-open` and
from then on carries binary frames between the two unread; inside is the
seal (`apps/daemon/src/transport/seal.ts`) — P-256 ECDHE against the home's static key, which
the phone pins by the fingerprint in the pairing QR, AES-256-GCM per
direction. What the relay sees of a sealed line is that it exists. Anyone
can run this relay for anyone — a friend's, a VPS, the Worker below — and
the home decides who it talks to, not the relay.

## Doors

- `wss://<relay>/hosts` — a home. First frame `{"t":"auth","hostId","secret"}`;
  the relay answers `{"t":"hello","origin","base"}`. Then `req` / `res` /
  binary chunks (`[4-byte id][bytes]`) / `end` / `abort`; pings every 30 s,
  a home silent for 60 s is dropped. Independently, every daemon link sends an
  application `ping` 30 seconds after `hello`; the relay returns the exact
  `pong`, and a missing acknowledgement for 10 seconds retires and redials the
  apparently-open carrier.
- The same outbound socket door accepts `machine-auth` only for an already
  enrolled installation/machine tuple. Its phone route is
  `/i/<installationId>/m/<machineRouteId>/…`; it carries daemon APIs but not
  pairing, device enrollment, or the installation shell.
- `POST /_tend/v1/machine-enroll` — the private activation control plane. An
  exact live home authorizes one opaque machine-secret digest; the bounded,
  no-CORS endpoint never accepts a raw machine secret or creates a phone route.
- `https://<relay>/h/<hostId>/…` — a phone (path mode). The relay strips the
  prefix and hands the daemon `x-tend-base: /h/<hostId>` so the page is
  served base-relative. In path mode all homes share one origin, so
  `/v1/*` requests require same-origin proof from that home's own page:
  `Sec-Fetch-Site: same-origin` or a `Referer` path under `/h/<hostId>/`.
  **Path mode is one home per phone.** The phone's device record and key
  vault are the browser's, scoped to the origin and not to the home: a
  phone paired to two homes on one relay in path mode overwrites its own
  pairing, and a page of one home can reach for another's key material
  once it knows that home's id. A phone that must reach several homes
  uses subdomain mode below, or the launcher's sealed line (one origin per
  pipe, on the phone itself). Registrations can be pinned with
  `ALLOWED_HOMES`, a comma-separated list of host ids; an empty or absent
  value accepts any home.
- `https://<hostId>.<domain>/…` — a phone (subdomain mode), when
  `TEND_RELAY_DOMAIN` is set and a wildcard certificate sits in front. Each
  home gets its own origin — the stronger posture.
- `wss://<relay>/h/<hostId>/pipe` — a phone's sealed pipe. The relay gives
  it an id from the home's counter (so it never collides with a request),
  tells the home `{"t":"pipe-open","id"}`, and forwards binary frames both
  ways as chunks under that id, unread. Either end says
  `{"t":"pipe-close","id"}` — the home may add `code` and `reason`, which
  the phone hears as its close. A text frame on a pipe closes it (4400);
  a home that is not there closes it at once (4502 `home-away`); the 33rd
  pipe on one home is refused (4429).

Answers: 502 `home-away` when the home is not connected; 429 on
`/v1/pair` beyond 10 attempts a minute from one address; 413 beyond 1 MiB.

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
`apps/daemon/src/transport/relay-link.ts`); Settings › Connections › Relay dials any other. Nothing else
to configure — the desktop mints its home id and secret at first run, the
phone scans the QR. The mounted volume stores only the opaque machine-fence
SQLite registry used by authenticated remote activation. Omitting
`TEND_RELAY_MACHINE_FENCE_PATH` keeps a local/dev relay legacy-only: `/h`
continues unchanged and the private machine-enrollment endpoint returns 503.

For another container host, build from the repository root:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
```

The image preserves `apps/relay/` and its shared `packages/protocol/src/`
imports. The Dockerfile's adjacent ignore file limits the build context to
those TypeScript sources and the relay package manifest.

The Cloudflare Worker relay is experimental until its unauthenticated-socket
and oversized-frame ceilings are hardened; the Bun relay already has them.

What the Worker does not carry over from Bun: the relay-initiated WebSocket
protocol ping (the runtime has no `ping()`). The shared application `ping` /
`pong` control frames instead give Bun and Worker links the same bounded
half-open detection and redial behavior. A phone that
hangs up reaches the home as an abort through `enable_request_signal` +
`request_signal_passthrough` (set in `wrangler.toml`) and the Worker's own
pipe of the answer; `wrangler dev`'s local proxy never passes a disconnect
on, so that one behaviour is the production runtime's to prove (the suite
skips it locally and says so). Inside the object a phone's stream ends
cleanly rather than with an error (an errored stream is an uncaught error
that resets the object); a phone's client reopens on any end.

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
never holds the code); `POST /pair-lookup {"code":"XXXX-XXXX"}` answers
`{"home":"<hostId>"}`, `404 code-unknown`, or `429` after five tries from one
address in ten minutes. It is the one route answered with CORS (`*`) — the
launcher's page is another origin. The daemon still judges the code itself at
`/v1/pair`; the lookup only says where to knock.

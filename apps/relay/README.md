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
  installation/machine tuple only when durable home ownership is configured.
  Its sealed pipe is
  `/i/<installationId>/m/<machineRouteId>/pipe`.
- `POST /_tend/v1/machine-enroll` — activation control plane, disabled until
  durable home ownership and machine fencing are both configured. An exact
  live, fenced home then authorizes an opaque machine-secret digest. This
  bounded, no-CORS endpoint does not accept a raw machine secret.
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

The hosts socket authenticates a daemon; the `/h/<hostId>/pipe` and machine
pipes carry sealed frames. The private machine-enrollment control accepts an
opaque credential digest from the live home. The browser page door was removed
(LD-07, #186), and public pairing lookup now returns 404. Application requests,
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

The shipped Worker has no `TEND_RELAY_HOME_FENCES` mode, so it offers no
machine door. Enabling `durable-object-v1` creates a sticky home ownership
authority, but an empty authority accepts its first claimant. Migrate an
existing unfenced relay only with a trusted owner-first plan; knowing a public
home id is not ownership proof.

An existing Worker can stage that owner-first cutover through deployment
bindings. Obtain each wanted home's exact `{homeId,generation,secretDigest}`
from its trusted Mac daemon over its private local socket. The digest is
SHA-256 of the home transport secret; the secret itself must never enter the
migration binding, a Page, relay request, or operator log. A public pipe URL,
relay health response, and an unfenced hibernated socket attachment do not
prove ownership.

Review the complete wanted home scope before deploying. Supply these two
bindings together through the authenticated deployment control plane:

```toml
# Operator-staged values; replace placeholders with the private owner proof.
TEND_RELAY_HOME_FENCES = "durable-object-v1"
TEND_RELAY_HOME_FENCE_MIGRATION = '{"version":1,"owners":[{"homeId":"<26-character-home-id>","generation":0,"secretDigest":"<64-lowercase-hex-digest>"}]}'
```

The migration is strict JSON, at most 16 KiB and 32 unique homes. It rejects
unknown fields, invalid ids, generations, digests, duplicates, and empty owner
lists. With no existing `ALLOWED_HOMES`, the migration binding admits exactly
its seeded home ids. An explicitly configured allowlist is preserved exactly
and must name exactly that same home set; an uncovered or extra wanted home
refuses initialization before storage or sockets change. All wanted existing
owners therefore need trusted proof before this global cutover. The binding
does not derive an owner from a socket attachment or public authentication.

Before reconstructing sockets, one Durable Object transaction compares all
standing owners, writes absent proved owners, enables the sticky mode, and
persists the exact canonical migration manifest. An existing different owner
is refused; no home or machine fence is reset. A failed write rolls the whole
transaction back. Existing pre-enrolled machine fences keep their exact
bytes. Legacy generation-zero home attachments restore only if they match
the proved owner; a foreign attachment is refused. A pre-enrolled machine
can then restore and carry its sealed pipe independently of the Mac.

Reapplying the exact manifest is idempotent. A later home rotation through
the normal authenticated protocol is retained; its initial seed never rolls
that owner back. A changed manifest, missing owner, corrupt receipt, or
regressed owner fails closed. The one-shot migration binding may be removed
after verification while retaining `TEND_RELAY_HOME_FENCES`; removing it also
removes its temporary derived admission scope, so separately review the
normal allowlist policy. Sticky fencing cannot be disabled. This mechanism
adds no public home-seeding endpoint and changes no default without its
explicit migration binding. Prepare and review a concrete deployment plan
and rollback version before applying these values to a live relay.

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
container host. The shipped volume path stores the opaque machine-fence
SQLite registry but leaves the machine door disabled. A Bun relay offers that
door only with both `TEND_RELAY_MACHINE_FENCE_PATH` and an explicit
`TEND_RELAY_HOME_FENCE_PATH` for durable home ownership. The sealed
`/h/<hostId>/pipe` route continues to work while the private
machine-enrollment endpoint returns 503. An existing unfenced relay cannot
securely backfill its home owners just by enabling an empty SQLite file; use
a trusted owner-first migration before setting the home-fence path.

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
`TEND_RELAY_MACHINE_FENCE_PATH` is set. It requires the separate durable
`TEND_RELAY_HOME_FENCE_PATH` to admit machine routes; without both, it keeps
only the home pipe. Stop it with Ctrl-C; it drains its sockets.

## Tests

`bun test` in this directory — a fake home and a fake phone through the real
relay: `relay.test.ts` in process under Bun, `worker.test.ts` against the
Worker under `wrangler dev` (local workerd, no account; it starts wrangler
itself, or uses `TEND_RELAY_TEST_URL` when one is already running).

## Pairing on a shared relay

Only a trusted Tend installation on a Mac or Linux computer shows the pairing
QR. It names that installation's home route and seal fingerprint. The bundled
phone launcher scans that complete QR and opens the pinned native home door
before its page can create a key. A machine route cannot mint a pairing code
or serve `/v1/pair`. The public `/pair-lookup` path answers 404 on both relay
hosts; there is no global code-to-home lookup or CORS pairing route.
The home gateway also keeps the code digest off the relay's control channel.

The relay may carry several installations. Once the ownership gate is enabled,
a machine authenticates an exact
`{installationId, machineRouteId, generation, secret}` tuple; its sealed pipe
is keyed by both installation and machine route. A public pipe URL identifies
where to send opaque frames, but it does not grant a phone session. Automatic
machine doors remain disabled until the signed-phone, grant convergence, and
malicious machine response proofs in `backlog/launch-decoupling/ld10b-security-audit.md`
pass.

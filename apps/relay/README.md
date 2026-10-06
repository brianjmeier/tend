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

The relay remains multiuser. An absent or empty `ALLOWED_HOMES` accepts
independent homes; an explicitly configured list remains an operator policy.
A migration owner list never becomes that list or changes it.

Fresh HOME identities use `h2-` followed by the full canonical base32 SHA-256
of `"tend relay home id v2\0"` and the canonical existing 256-bit transport
secret. The actual secret on the existing authenticated uplink must prove
that id before a generation-zero owner is persisted. Supplying a digest,
a public id, or an attachment is not a birth proof. Wrong secrets, malformed
padding and unknown namespaces refuse; an h2 id never falls back to legacy
admission. Machine route ids stay 26 characters. Existing saved home ids,
transport secrets, seals, device records and on-device key origins are not
reminted by an upgrade.

`durable-object-v1` enables sticky per-home ownership. Known owners always
require their exact stored generation and secret digest. Their current proof
supersedes stale or unproved socket metadata; a different owner cannot replace
them. Only a live home with current durable ownership may enroll a machine or
receive the `machine` capability in its greeting. Existing independently
fenced machine routes remain usable when that home is away.

An unknown 26-character legacy id keeps the old sealed-home pipe behavior,
explicitly **without durable ownership or machine-enrollment authority**.
Its attachment may restore that same legacy-only pipe, never create an owner
record. This retains the old availability/first-claim risk; it does not solve
legacy TOFU. There is no cryptographic link between those older random ids
and their secret, so automatic secure promotion from a public claim would
be unsafe. Other legacy users can obtain their own private Mac owner proof
and have the relay operator import it later without changing ids or pairing.

Obtain each legacy home's `{homeId,generation,secretDigest}` from its trusted
Mac daemon over the private local socket. No raw secret belongs in a migration
binding or operator log. Normal WSS uplink authentication still uses the
existing transport credential; phone data remains sealed end to end.
A public pipe URL, machine record, health response or unfenced socket
attachment is not ownership proof.

Supply a bounded add-only batch through the authenticated deployment control
plane, with a new opaque operation id for each additional batch:

```toml
TEND_RELAY_HOME_FENCES = "durable-object-v1"
TEND_RELAY_HOME_FENCE_MIGRATION = '{"version":2,"batchId":"operator-import-1","owners":[{"homeId":"<legacy-26-character-id>","generation":0,"secretDigest":"<64-lowercase-hex-digest>"}]}'
```

A batch is strict JSON, at most 16 KiB and 32 unique legacy homes. Its id is
1–64 lowercase letters, digits, underscores or hyphens. It validates every
standing owner before any writes. One transaction adds missing proved owners,
initializes the sticky mode when necessary, and records the exact canonical
batch. It does not edit or remove existing ownership or machine fences.
Failures roll back the complete transaction. Reusing an operation id with a
different batch refuses. Replaying a committed batch retains a later authorized
owner rotation and never rolls it back. A later batch imports another legacy
owner independently. The earlier version-one receipt is retained and remains
idempotent; it no longer restricts public admission.

Corrupt receipts, missing mode markers or contradicted owner evidence fail
closed rather than being repaired from attachments. Keep verified authority
backups: loss of ownership/generation history cannot safely be treated as a
fresh store, particularly after transport-secret rotation. Recover through a
verified backup or a separately reviewed trusted owner operation, preserving
existing addresses and phone keys. The import binding may be removed after
verification; sticky fencing remains and normal admission is unchanged. There
is no public legacy-owner mutation endpoint. Review a concrete deployment and
recovery plan before changing a live relay.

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

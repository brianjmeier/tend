# The Tend relay

The relay lets a phone reach Tend on a computer that takes no calls from
outside. The computer's daemon dials out to the relay and stays on the line,
and a phone dials the same relay; the relay passes bytes between the two and
keeps nothing. Everything the phone and the daemon say to each other is sealed
end to end before the relay sees it, so the relay carries it without reading it.

## What a relay can see, and what it cannot

The seal is a P-256 agreement against the daemon's own key and a one-time key,
and AES-256-GCM each way. The phone learns the daemon's fingerprint from the
pairing link, so it talks to that daemon and no other.

A relay sees:

- **The route.** Its name is made from the daemon's public key, and on each
  line the daemon signs the relay's challenge with that key.
- **Each phone's handshake:** from the phone, a one-time public key and the
  daemon's fingerprint; from the daemon, its own public key, a one-time public
  key and a 16-byte proof.
- **The sealed frames' outside:** how long each one is (what was said plus 16
  bytes), when it passed, which way, on which phone's line, and how many bytes
  each end has read.
- **Whether a phone on a line has proved itself,** because the daemon tells
  the relay to stop holding that line's bytes to a stranger's bound.
- **The words a daemon gives when it closes a line,** each one from a fixed
  list in `apps/daemon/src/phone/told.ts`, never anything a phone or a person
  wrote.
- What any server sees: the address each line comes from, and when.

A relay cannot see the pairing code, a phone's name or key, which procedure a
phone calls, the request's path, what it sends, the answer, the data stream,
a refusal's words, or the app's credential. It cannot pose as the daemon to a
phone. A relay that changes one bit of a frame, drops one, sends one twice or
swaps two breaks the line at that frame, and nothing of it is served. A phone's
proof is signed for one sealed line, so a relay cannot reuse it on another.
`apps/daemon/src/phone/relay-reads-nothing.test.ts` records every frame a relay
carries and checks each of these.

A relay can refuse to carry a line, or drop it. Choose a relay you trust to
stay up, not one you trust to keep secrets.

## No account

Nothing here needs an account of Tend's, and there is no sign-in anywhere. A
daemon holds a route by its key alone: the relay checks the signature and
keeps no list of who may use it. A phone pairs by a link and a code shown in
the daemon's settings; the link never passes through the relay, and the code
is said only inside the seal.

So anyone who can reach a relay can hold a route of their own on it. Each
route holds at most 32 lines, 8 of them from phones that have not proved
themselves, and a frame is at most 4 MiB.

## Run your own

### A computer of your own

From a checkout of this repository, with Bun 1.4.2 or newer and nothing
installed:

```sh
bun run relay --port 8791
```

It says `tend relay: listening on http://127.0.0.1:8791`, and it listens on
this computer only. A daemon on the same computer can use
`http://127.0.0.1:8791` as it is, and so can the iOS simulator on a Mac. A
phone cannot. It reaches a relay only over `https`, for three reasons in the
code:

- The daemon takes a plain `http` relay only on its own computer (`127.0.0.1`,
  `::1` or `localhost`) and refuses any other: plain `http` would carry the
  line in the clear (`relayRefusal` in `apps/daemon/src/phone/index.ts`).
- The phone app opens a line only to `wss:`; plain `ws:` only to its own
  `127.0.0.1` or `localhost` (`connect-src` in
  `native/shell/tauri.ios.conf.json`).
- iOS lets the app make a plain connection only on the local network
  (`NSAllowsLocalNetworking` in `native/shell/Info.ios.plist`), so a relay
  elsewhere needs a certificate the phone trusts.

The relay's address is a host with no path, such as
`https://relay.example.com`, so the relay sits at the root of its host.

**`--public-url`** is the `https` address that phones and daemons use to
reach the relay. A daemon signs its claim of a route for the address it
dialled, and the relay checks the claim against its own address: the
`--public-url` when one is given, else the address it listens on. It never
takes that address from a request, so a relay in the middle cannot pass a
daemon's signature on to this one. Behind anything that puts `https` in front,
give `--public-url`, and write the same address in Tend. A relay told to
listen beyond this computer (`--host 0.0.0.0`) refuses to start without it.

Two ways to put `https` in front:

**A private network that hands out certificates.** With Tailscale, on a
computer of your tailnet, with HTTPS certificates turned on for the tailnet:

```sh
bun run relay --port 8791 --public-url https://<computer>.<tailnet>.ts.net
tailscale serve --bg 8791
```

The phone and the daemon's computer must both be on the tailnet: the phone
runs the Tailscale app. Nothing is open to the internet. Not run here; written
from Tailscale's documentation.

**A public name behind a reverse proxy.** Point a name such as
`relay.example.com` at the computer, open ports 80 and 443, and give Caddy a
`Caddyfile` of two lines; it fetches a certificate and passes WebSockets
through:

```text
relay.example.com
reverse_proxy 127.0.0.1:8791
```

```sh
bun run relay --port 8791 --public-url https://relay.example.com
caddy run
```

Not run here; written from Caddy's documentation.

### Any container host

Build the image from the repository's root, then run it:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
docker run -d --name tend-relay -p 8080:8080 tend-relay --public-url https://relay.example.com
```

The image holds the relay's program and the sources of the two packages it
imports (`packages/protocol`, `packages/world`), on Bun 1.4.2, and installs
nothing. Inside it the relay listens on every address at `$PORT`, 8080 unless
the host sets another; words after the image's name go to the relay. Put
`https` in front as above, or with the host's own. `apps/relay/src/image.test.ts`
fails if the relay imports a file the image does not hold.

Run here: the image built, and run with
`-p 127.0.0.1:8792:8080 tend-relay --public-url http://127.0.0.1:8792`, a
daemon on this computer pointed at it came up.

### Cloudflare

The Worker in `apps/relay/src/worker.ts` runs the same relay, with one Durable
Object per route:

```sh
cd apps/relay
bunx wrangler login
bunx wrangler deploy
```

It prints the address, `https://tend-gardens-door.<your-subdomain>.workers.dev`,
with a certificate already. This is the one host that needs an account, and
it is your own Cloudflare account, not one of Tend's. Its free plan holds the
Durable Objects `wrangler.toml` declares. The Worker takes its address from
Cloudflare, so it needs no `--public-url`. Not run here; written from
Cloudflare's documentation.

## Point Tend at it

In Tend's settings, under the computer whose daemon should answer, **The
phone** has two settings: turn it on, and write **The relay's address**, the
same `https` address as `--public-url`. Then it says:

- **Reached:** "Waiting for a phone.", with the pairing code, its QR code and
  its link; once a phone pairs, "Paired with 1 phone."
- **Refused:** "The relay refused this daemon: …" with the relay's words. A
  relay whose `--public-url` is not the address in Tend says "the claim does
  not own this route". An address the daemon will not dial says "The relay's
  address is kept but not dialled: …".
- **Away:** "Dialling the relay.", then "Dialling the relay again, try 2: …"
  with why, dialled again after 1, 2, 4, 8 and 16 seconds and then every 30.

The relay answers its health at `/health` with how many routes it holds.

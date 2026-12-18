# The Tend relay

The relay lets a phone reach Tend on a computer that takes no calls from
outside. The computer's daemon dials out to the relay and stays on the line,
and a phone dials the same relay; the relay passes bytes between the two.
Everything the phone and the daemon say to each other is sealed end to end
before the relay sees it, so the relay carries it without reading it, and no
host keeps any of it. What each host does keep is under "What each host
keeps".

## What a relay can see, and what it cannot

The seal is an X-Wing agreement, X25519 joined with ML-KEM-768, so a recording
of it stays sealed against a quantum computer as well as against today's. It
agrees one secret with the daemon's own key and one with a key the phone makes
for that line, and then seals with AES-256-GCM each way. Every signature, the
daemon's claim to its route and a phone's pairing and proof, is ML-DSA-65. The
phone learns the daemon's fingerprint from the pairing link, so it talks to
that daemon and no other.

A relay sees all of this, and nothing more:

- **What any server sees** of each line: the address it comes from, when it
  opens and closes, its HTTP headers, and the TLS server name it asked for.
- **The route and the daemon's key.** The route's name is made from the
  daemon's route public key. On each line the relay sends a `challenge`, and
  the daemon's `claim` holds that public key and its signature of the
  challenge. The relay answers with a `hello` that holds its own address.
- **Each phone's handshake.** From the phone, 1237 bytes: a one-time public
  key and the daemon's fingerprint. From the daemon, 2337 bytes: the daemon's
  seal public key and a secret sealed to the phone's one-time key. From the
  phone again, 1121 bytes: a secret sealed to the daemon's key. With the
  claim's key and the welcome's key, a relay can tie a route to a fingerprint,
  and so to every phone that pairs with that daemon.
- **The sealed frames' outside:** how long each one is, when it passed, which
  way, and on which phone's line. Each new phone line is a `pipe-open`, and
  how many bytes each end has read is a `pipe-ack` from the daemon and an
  `ack` from the phone.
- **A size, and not a length.** Before a frame is sealed it is filled out to
  the next of a few sizes: 256 bytes, 1 KiB, 4 KiB, and above that the next
  multiple of 16 KiB, up to the largest frame a route carries. The relay
  carries that size plus 16 bytes. Anything
  under 256 bytes is one size, so every call's first frame and every short
  answer look the same: 272 bytes.
- **What size and timing still give away.** A relay can count the frames, see
  when each passed and which way, and tell a long message, a large answer or
  a busy stream from a small one, to the nearest size. So it knows that a
  phone is in use and roughly how much moved, and from that it can sometimes
  guess what kind of call was made. By size alone it cannot tell one short
  call from another, nor pairing a new phone from proving a paired one: both
  are 16 KiB, whatever the phone's name. A phone whose name takes more than
  about 180 bytes is admitted in a longer frame than others.
- **Whether a phone on a line has proved itself:** the daemon sends
  `pipe-admitted` when it has, so the relay stops holding that line to a
  stranger's bound.
- **That the daemon is there:** it sends a `ping` every 25 seconds, numbered
  1, 2, 3 and on, and the relay answers each with a `pong`.
- **How each line ended:** the code and words of each `pipe-close` and of each
  line's close. The words come from a fixed list in
  `apps/daemon/src/phone/told.ts`, never from anything a phone or a person
  wrote, but they say what happened: "this phone's pairing was revoked", "the
  phone did not prove itself in time", "the phone is off". A phone that
  removes itself from the daemon's list makes one more short call, as long
  as any other, and its line then ends with "this line is done".
- **The relay's own refusals** to a daemon: `refused` with its reason, and
  "replaced by a newer claim" when another line claims the same route.

A relay cannot read the pairing code, a phone's name, key or id, the daemon's
private keys, a sealed line's session, the challenges a daemon sets a phone,
what a phone sends, the answer, the data stream, a refusal's words, or the
app's credential. It cannot pose as the daemon to a phone. A relay that
changes one bit of a frame, drops one, sends one twice or swaps two breaks the
line at that frame, and nothing of it is served. A phone's proof is signed for
one sealed line, so a relay cannot reuse it on another.

A relay can refuse to carry a line, or drop it. Choose a relay you trust to
stay up, not one you trust to keep secrets.

### The tests that hold this

- `apps/daemon/src/phone/relay-reads-nothing.test.ts` records every address a
  daemon or a phone dials and every frame a relay carries, on both doors. It
  checks that none of the things above that a relay cannot read is in any of
  them, that each address is the route's address and nothing more, and the
  value of every field of every control a daemon or a phone sends. It also
  checks the four ways of meddling, and that three calls by other paths, with
  other inputs and answers, are as many frames of one length. The relay in it is
  `core.ts` with test
  glue standing in for `program.ts` and `worker.ts`, on the fake lines of
  `packages/world`.
- `apps/daemon/src/phone/told.test.ts` makes each close happen and checks its
  code and words, and names the two no phone or relay can make happen.
- `apps/daemon/src/phone/sealed-line.test.ts`, "a proof signed for one sealed
  session is refused on another, even passed on by a middle that holds the
  daemon's own keys", holds the proof to its line.
- `packages/protocol/src/seal.test.ts`, "a welcome from another daemon, even a
  well-formed one, does not finish", holds the phone to its daemon.
- `packages/protocol/src/seal.test.ts`, "both ends name their session alike,
  another handshake with the same daemon is another session, and nothing a
  relay carried names it", holds the session to the two ends.
- `packages/protocol/src/phone.test.ts`, "to a relay, pairing a phone by link,
  by number or by typed code under any name it may have, and proving a paired
  one, are frames of one size", holds every way in to one size.

## What each host keeps

None of the following is what a phone and a daemon said.

- **The program, on a computer of your own or in a container,** keeps the
  routes and lines it carries in memory while they are open, and nothing on
  disk. When something fails it writes a line to its error output, such as
  "a route socket was already gone when it was closed 4403 (this phone's
  pairing was revoked): …": close codes and their words are in those lines. They
  are kept as long as whoever runs the relay keeps that output; a container
  host keeps it as long as its own logs.
- **The Cloudflare Worker** keeps the same facts in its Durable Object for each
  socket, so they live through the object sleeping: the route, the challenge
  it set and its deadline, its own address, the line's generation, the next
  pipe's number, when it last heard from the daemon, each pipe's number, and
  whether that pipe's phone has proved itself. They go when the socket closes.
  It keeps one alarm in the Durable Object's storage, for its next look at the
  route's lines, every 30 seconds while a daemon holds the route. Its error
  lines, like the program's, go to Cloudflare's logs for as long as your
  account keeps them.

## Accounts

Tend needs no account and has no sign-in of its own. A daemon holds a
route by its key alone: the relay checks the signature and keeps no list of
who may use it. A phone pairs by a link and a code shown in the daemon's
settings; the link never passes through the relay, and the code is said only
inside the seal.

So anyone who can reach a relay can hold a route of their own on it. Each
route holds at most 32 lines, 8 of them from phones that have not proved
themselves, and a frame is at most 4 MiB.

Where you host it needs what that host needs of yours:

- **A computer of your own,** for a daemon and the iOS simulator on that
  computer: nothing.
- **A tailnet:** a Tailscale account, with the phone and the daemon's computer
  both signed in to it.
- **A public name:** a domain name you own, pointed at a computer that can
  take connections on ports 80 and 443.
- **A container host:** that host's account.
- **Cloudflare:** a Cloudflare account.

## Run your own

Tend runs no relay for you. A daemon dials the one written in its settings,
or the one it runs itself, and with neither a phone cannot reach it. A phone
reaches a relay only over https, so a relay on a computer of your own needs
Tailscale or Caddy in front of it, both below.

### A computer of your own

Tend carries the relay, so on any computer where Tend runs, Tend runs the
relay itself, with nothing else installed. In Tend's settings, under the
computer that should run it, **The phone** has a switch, **Run a relay on
<computer>**. Turned on, that computer's daemon starts the relay it carries on
port 8080 and stops it when the switch is turned off or the daemon stops.
Under the switch it says what the relay is doing:

- "Starting the relay.", then "The relay listens at http://127.0.0.1:8080."
- "The relay stopped: …" with why, such as another program holding port 8080.
  It is not started again on its own: turn the switch off and on again.

With no relay's address written, the daemon dials the relay it runs, and
the settings say "No phone reaches the relay on <computer> yet: it answers
<computer> only." That relay listens on that computer only, so **Pair a
phone** is held, saying "Pairing waits for the relay's https address." A phone reaches a relay only over `https`, for three reasons
in the code:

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

Without the app, with a copy of Tend's repository and Bun 1.4.2 or newer, the
same relay runs from the repository's root:

```sh
bun run relay --port 8080
```

It says `tend relay: listening on http://127.0.0.1:8080`, and it listens on
this computer only. In Tend, write the address it printed, exactly:
`http://127.0.0.1:8080`. The relay checks a daemon's claim against that
address, so `http://localhost:8080` is refused with "the claim does not own
this route".

### Put https in front

A daemon signs its claim of a route for the address it dialled, and the relay
checks the claim against its own public address. It never takes that address
from a request, so a relay in the middle cannot pass a daemon's signature on to
this one. Behind anything that puts `https` in front, the public address is
the `https` one:

- **The relay Tend runs** answers to the relay's address written in the same
  settings. Write the `https` address there, and Tend starts the relay again
  answering to it.
- **A relay you run by hand** is told it with `--public-url`, and you write
  the same address in Tend. Without it, the relay's public address is the one
  it listens on. A `--public-url` that starts with `http` is right only for a
  relay on this computer that a daemon on this computer dials, such as a
  container published on `127.0.0.1`. A relay told to listen beyond this
  computer (`--host 0.0.0.0`) refuses to start without one.

There are two ways to put `https` in front.

**A private network that hands out certificates.** With Tailscale, on a
computer of your tailnet, with HTTPS certificates turned on for the tailnet,
turn on **Run a relay on <computer>**, write
`https://<computer>.<tailnet>.ts.net` as the relay's address, then:

```sh
tailscale serve --bg 8080
```

The phone runs the Tailscale app. Nothing is open to the internet. Not run
here; written from Tailscale's documentation.

**A public name behind a reverse proxy.** Point a name such as
`relay.example.com` at the computer, and open ports 80 and 443 to it. Caddy
binds both ports itself, so it runs as a user allowed to bind them. Give it a
`Caddyfile` of two lines; it fetches a certificate and passes WebSockets
through:

```text
relay.example.com
reverse_proxy 127.0.0.1:8080
```

Turn on **Run a relay on <computer>**, write `https://relay.example.com` as
the relay's address, then, in the folder of the `Caddyfile`:

```sh
caddy run
```

Not run here; written from Caddy's documentation.

### Any container host

Build the image from the root of your copy of Tend's repository, then run it.
Publishing on `127.0.0.1` keeps the plain port off the network, for the Caddy
above to put `https` in front of:

```sh
docker build -f apps/relay/Dockerfile -t tend-relay .
docker run -d --name tend-relay -p 127.0.0.1:8080:8080 tend-relay --public-url https://relay.example.com
```

The image holds exactly the files the relay imports, from `apps/relay`,
`packages/protocol` and `packages/world`, on Bun 1.4.2, and installs
nothing. Inside it the relay listens on every address at `$PORT`,
8080 unless the host sets another; words after the image's name go to the
relay. Put `https` in front as above, or with the host's own.
`apps/relay/src/image.test.ts` fails if the image holds a file the relay does
not import, or lacks one it does.

Run here: the image built, and run with
`-p 127.0.0.1:8792:8080 tend-relay --public-url http://127.0.0.1:8792`, a
daemon on this computer pointed at it came up.

### Cloudflare

The Worker in `apps/relay/src/worker.ts` runs the same relay on Cloudflare,
with one Durable Object per route, so no computer of yours has to stay on for
it. It is a relay for you: deploy it to your own Cloudflare account, and write
its address only in your own Tend. Anyone who reaches it can hold a route on
it, as "Accounts" says, and what they use counts against your account.

You need a Cloudflare account, a copy of Tend's repository, and Bun 1.4.2 or
newer. Wrangler, Cloudflare's command line, runs through `bunx` with nothing
installed. Not run here; written from Cloudflare's documentation and checked
against `wrangler.toml` and `worker.ts`.

**1. Sign in.** From the repository's root:

```sh
cd apps/relay
bunx wrangler login
```

It opens a browser to let Wrangler act for your account.
`bunx wrangler whoami` says which account that is.

**2. Deploy.** In `apps/relay`:

```sh
bunx wrangler deploy
```

Wrangler reads `wrangler.toml`: the Worker is named `tend-phone-relay`, its
code is `src/worker.ts` with what it imports from `packages/`, and the
binding `ROUTES` holds the Durable Object class `RouteDoor`. On the first
deploy it applies the migration tagged `v1`, which makes `RouteDoor` a
Durable Object kept in SQLite, the only kind the Workers Free plan has. If
your account has no `workers.dev` subdomain yet, Wrangler asks you to choose
one. It prints the Worker's address,
`https://tend-phone-relay.<your-subdomain>.workers.dev`, with a certificate
already.

To give it another name, deploy with `--name`, such as
`bunx wrangler deploy --name my-tend-relay`, and use that name each time.
Never edit the `v1` migration after it is deployed: renaming or removing
`RouteDoor` is a change of its own, in Cloudflare's Durable Object
migrations.

**3. Check it.** It answers its health, as "What each host answers" says:

```sh
curl https://tend-phone-relay.<your-subdomain>.workers.dev/health
```

says `{"relay":"tend"}`.

**4. A name of your own, if you want one.** With a domain whose zone is on
Cloudflare, add it to the Worker in Cloudflare's dashboard: **Workers &
Pages**, the Worker, **Settings**, **Domains & Routes**, **Add**, **Custom
Domain**. Cloudflare makes the DNS record and the certificate. The Worker
checks a daemon's claim against the address the daemon dialled, so the
`workers.dev` address and your own name both work: write one of them in Tend,
and pair phones with that one.

**5. Point Tend at it.** In Tend's settings, under the computer whose daemon
should answer, **The phone**: turn on **A phone reaches <computer>**, leave
**Run a relay on <computer>** off, and write the Worker's `https` address as
**The relay's address**. It says "Waiting for a phone.", as "Point Tend at
it" says.

**Afterwards.** `bunx wrangler tail` shows the Worker's error lines as they
come. When an update of Tend changes `apps/relay` or a file it imports, deploy
again from the same copy of the repository the daemon was built from.
`bunx wrangler delete` removes the Worker.

## What each host answers

- The program, on a computer or in a container, answers `/` and `/health` with
  `{"relay":"tend","routes":1}`, where the number is how many routes it holds
  now.
- The Worker answers `/` and `/health` with `{"relay":"tend"}` and no count:
  each route is its own Durable Object, and none of them counts the others.
- Both answer a route's address, `/r/<route>`, with a page that says what the
  route is for; its two doors, `/r/<route>/endpoint` and `/r/<route>/pipe`,
  with 426 to anything but a WebSocket; and anything else with 404.

## Point Tend at it

In Tend's settings, under the computer whose daemon should answer, **The
phone** has three settings: turn it on, turn on **Run a relay on
<computer>** if that computer runs the relay, and write **The relay's
address**: the `https` address in front of the relay, the same as its
`--public-url`, or the one a relay run by hand printed. Left empty, the daemon
dials the relay its computer runs. Then it says:

- **Reached:** "Waiting for a phone.", with the pairing code, its QR code and
  its link; once a phone pairs, "Paired with 1 phone."
- **Refused:** "The relay refused this daemon: …" with the relay's words. A
  relay whose `--public-url` is not the address in Tend says "the claim does
  not own this route". An address the daemon will not dial says "The relay's
  address is kept but not dialled: …".
- **Away:** "Dialling the relay.", then "Dialling the relay again, try 1: …"
  with why, counting up each time, dialled again after 1, 2, 4, 8 and 16
  seconds and then every 30.

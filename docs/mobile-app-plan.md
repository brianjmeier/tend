# Tend Mobile — plan

> **2026-09-03 — the sealed line (supersedes the relay's trust posture below).**
> Built on `claude/sealed-line`; the critique that led here is the canvas
> "Tend's relay, critiqued" (see the session notes). What changed:
>
> - **The relay is blind.** A phone opens a PIPE (`wss://<relay>/h/<id>/pipe`) and the
>   relay carries binary frames between phone and home unread. Inside is the SEAL
>   (`src/seal.ts`): the home's static P-256 key, minted at first run and kept in
>   `gateway.json`; its 32-letter FINGERPRINT rides the pairing QR beside the code
>   (`#pair=<CODE>&key=<fingerprint>`) and the phone pins the home by it. One round
>   trip (Noise XK in spirit — ephemeral against static, ephemeral against ephemeral,
>   HKDF over the transcript) yields one AES-256-GCM key per direction; frames are
>   counted, so a replayed or reordered frame breaks the line. The device session
>   (cookie or bearer) rides inside unchanged: the seal is transport, the session is
>   identity. The wire inside is the relay's own request vocabulary
>   (`req`/`res`/chunk/`end`/`abort`), so the arm answers a sealed request through the
>   very same door (`answer-frames.ts` is the one loop; `sealed-door.ts` the home's
>   end; `seal-client.ts` the phone's).
> - **The relay is anyone's.** With nothing to read, the relay is a commodity: the
>   Bun program on any box, the Cloudflare Worker, Fly, a friend's. `ALLOWED_HOMES`
>   still pins one, but privacy no longer depends on who runs it. The relay's
>   remaining powers are availability (it can refuse to carry) and metadata (which
>   home ids are connected, when).
> - **Direct lines first.** The arm opens the same `/pipe` on its own doors — the
>   LAN address, and a global IPv6 address when the Mac has one (a public door with
>   no relay in it; the router's firewall decides whether it is reachable). A paired
>   phone asks `GET /v1/lines` for today's doors (`{fingerprint, lines}`) and tries
>   them nearest first: `lan`, `ipv6`, then `relay`. NAT-PMP/PCP/UPnP port mapping was
>   probed on the reference router and refused on all three, so IPv4 port mapping is
>   not built. The status carries `fingerprint` and `lines`; `tend gateway` prints them.
> - **What the seal does not do.** It does not make the relay-served *page* private:
>   a page loaded through the relay's https door runs code the relay served, so the
>   browser/PWA path is still "trust the relay's code" — the vendors' posture. The seal
>   pays off on the launcher path: the APK's next step is a local proxy (Rust, in the
>   Tauri process) that opens the sealed line and serves the daemon's page to the
>   webview at `http://127.0.0.1:<port>/` — a secure context, so the P-256 device key
>   works there too, and no code and no byte ever comes from the relay.
>   `seal-client.ts` is that proxy's reference. A service-worker bootstrap could do
>   the same for the PWA later; neither is built yet.
> - **Path mode is one home per phone (ruled 2026-09-03).** In path mode every home
>   shares the relay's origin, and the phone's device record and key vault are
>   origin-scoped, not per-home: a phone paired to two homes on one relay overwrites
>   its own record, and a page of one home can use another home's key material once
>   it knows that home's id. This is documented as the rule rather than engineered
>   around: one home per phone on the page path. A phone that needs several homes
>   uses subdomain mode (a wildcard domain) or the launcher's sealed line, which has
>   one origin per pipe on the phone itself.
> - **The relay is one field (2026-09-03).** Settings › Phone shows the relay the
>   home dials — the app's Worker by default (`DEFAULT_RELAY_URL`,
>   `wss://tend-relay.tend-relay.workers.dev/hosts`) — as a plain editable URL kept
>   in `gateway.json` (`relayUrl`; `gateway.relay {url}` on the socket). Changing it
>   redials at once; clearing it brings the default back. `TEND_RELAY_URL` and
>   `<state>/relay.url` remain a developer's override of the default.
> - **New key (2026-09-03).** `gateway.rekey` mints a fresh seal key, drops every
>   paired device (their pin is dead), ends their sessions, mints a fresh code and
>   redials so the QR carries the new fingerprint. Settings › Phone asks before it
>   does it: every phone must scan again.
>
> **2026-08-29 — the build arc, on `main`.** The plan below (2026-08-16) stands; four
> things changed when it was built:
>
> - **Take-over (§3.4, M3) is not in v1.** Since 2026-08-22 every station runs on the
>   chat surface, and the chat already rides plain HTTP
>   (`/v1/sessions/<id>/conversation/stream`, `sessions.prompt`). Interacting with agents
>   from the phone needs no daemon-hosted PTY; terminals keep answering "open the app".
> - **The APK is a thin shell.** `tend/launcher/` is its own tiny Tauri 2 Android
>   app: a launcher page that remembers the Mac's address and navigates its webview to
>   the daemon-served phone app at `http://<address>:7420/`. The React app never ships
>   inside the APK — skew-proof by construction (§3.3's argument), and no CORS.
> - **Pairing is a short code, not a QR-only token.** The desktop mints `XXXX-XXXX`
>   (10 minutes, dies on success, burns after five wrong tries); the phone posts it to
>   `POST /v1/pair {code, name}` and receives its 48-hex device token, stored hashed on
>   the daemon (`gateway.json`). The QR encodes `http://<address>:<port>/#pair=<CODE>`
>   for the Chrome/PWA path. Socket-only procedures: `gateway.status`,
>   `gateway.configure {enabled}` (minting a code as it turns on), `devices.pair`,
>   `devices.revoke {id}`; `tend gateway` prints the status.
> - **Bind order.** A 100.64/10 (Tailscale-class) address when one exists, else the
>   primary LAN IPv4; never `0.0.0.0`. `TEND_GATEWAY_BIND` overrides for development.
>   The private address is the daemon's own door (scripts, development); a phone is
>   never handed it.
> - **The away link (2026-08-30, supersedes D1's overlay-only stance).** Brian: "scan
>   the QR and it just works anywhere; any configuration is a leak." The daemon dials
>   OUT to the Tend relay (`tend/relay/`, deployed once by the developer, default
>   `wss://tend-relay.fly.dev/hosts`) with an id and secret it minted at first run;
>   the phone speaks HTTPS to the relay at `https://<relay>/h/<id>/`, which carries
>   each request down the Mac's socket and streams the answer back — nothing inbound,
>   nothing to configure. The relay stores nothing and sees plaintext (TLS ends
>   there): the vendors' posture (Claude Code, Codex). An end-to-end layer above the
>   relay's wire is the named next arc; the relay carries ciphertext unchanged.
>   Sessions: pairing hands the daemon a public key (or, on a plain-http page where
>   WebCrypto is absent, a secret); the daemon answers hour-long HttpOnly cookies
>   scoped to the page's base (`/h/<id>/v1`), renewed silently; a quiet stream says
>   `keepalive` every minute so the relay's idle limit never cuts it.
>
> - **Credential and sessions (2026-08-30, the away link).** Pairing enrols a
>   credential chosen by the page's station: on https (the tunnel) a P-256
>   keypair whose private half is non-extractable in IndexedDB — no script on
>   the origin, authored views included, can read it — and the daemon keeps only
>   the public half; on plain http (the LAN) `crypto.subtle` does not exist, so
>   the page keeps the 48-hex secret the daemon minted, readable by any script on
>   the origin: the posture a bearer always had, now confined to the home
>   network. Either proves a SESSION (`POST /v1/session`, a signature over a
>   one-use nonce or the secret itself) that the daemon answers with an
>   HttpOnly, SameSite=Strict cookie on `/v1`, an hour long, Secure whenever the
>   request came over https, renewed quietly ten minutes before it ends.
>   Sessions live in daemon memory (a restart means every phone proves itself
>   again on its next request, unseen). A revoke ends the device's sessions at
>   once; the next request answers `session-expired`, the renewal answers
>   `device-unpaired`, and the phone lands on the pairing screen. Any request
>   naming an Origin other than the served one is refused (`origin-refused`).
>   The secret is still accepted as a bearer on the arm — for scripts and the
>   CLI — since a secret over the wire is what the http path already is.
>
> Layout as shipped: the phone renders the same board as one column at three depths
> (Home rows → a station's region + sessions → the conversation), hardware back walks
> up; a tablet gets two columns and the worker's whiteboard full-screen (the Board
> Companion). Canvases: Tend Mobile, Board Companion, Tend Windows (design artifacts).


*A side project on `claude/tend-mobile` (worktree `~/dev/tend-wt-mobile`),
deliberately separated from mainline Tend work. This document is the plan's
single source. Vocabulary is `rebuild-plan.md`'s; the shipped shape it builds
on is `docs/architecture.md` (§2 the wire, §6 remote machines, §9 the shell
seam). File references below are against `1c7891b5` / v0.1.22.*

## 1. Product law

**Tend Mobile runs nothing.** The phone is a second renderer of the Mac's
reading daemon — the same daemon the desktop app reads. It shows the whole
merged canvas (local stations *and* every SSH machine's), sends messages,
reads mail, dispatches actions, and speaks the same verbs, because the
reading daemon already owns all of that on the phone's behalf. Nothing is
hosted on the phone, no station code runs there, and no state lives there
beyond presentation preferences and the pairing credential.

Consequences the user accepts by design:

- **The Mac must be awake and running.** The phone connects to the reading
  daemon on the main machine; if that machine sleeps, Mobile is offline.
  This is the exact posture the desktop app already has toward remote
  machines — `provisioning` / `reconnecting` are honest states, last-good
  snapshots are not invented (`snapshot-merge.ts`).
- **The phone is a client of one daemon, ever.** It does not know SSH, does
  not deploy, does not merge. The reading daemon merges remote snapshots
  onto one clock and routes verbs to hosting daemons (`remote-routing.ts`);
  Mobile inherits the entire multi-machine world through that one wire.

Why this is small: the wire is already HTTP framing — `GET /v1/health`,
`GET /v1/board/stream` (NDJSON), `GET /v1/views/<ctx>/<fingerprint>`,
`POST /v1/rpc/<name>` (`src/daemon-server.ts:664-719`) — it just happens to
travel over a user-private Unix socket today. And the renderer already
stands behind five explicit ports with three existing `TendClientPort`
implementations (`ui/src/main.tsx` is the ~45-line composition root;
`docs/architecture.md` §9 names the replaceability as a kept decision). The
project is: give the wire a transport a phone can reach, give that
transport the auth the socket's filesystem permissions used to provide, and
supply the ports.

## 2. The three roles

Today there are two roles on one daemon implementation: the *reading
daemon* (discovery, SSH custody, the merged canvas) and *hosting daemons*
(delegated stations). Mobile adds a third role that already almost exists:
the **network reader** — a client with user authority that is not the
native shell.

```
[ Phone: renderer only ] ──TLS/tailnet + token──▶ [ Mac: reading daemon ] ──ssh──▶ [ devbox: hosting daemon ]
[ Desktop app ] ─────────────uds.rs────────────────────────┘
```

The ssh analogy Brian named holds precisely, one level up: for remote
machines, Tend manages the connection while *authentication is
`~/.ssh/config`'s business* (`architecture.md` §6 "Not owned"). For Mobile,
Tend manages the channel while *reachability is the private network's
business* — Tailscale (or any WireGuard-class overlay) makes the Mac
addressable from the phone; Tend does not ship a relay service, NAT
punching, or a cloud dependency. What Tend must newly own is the
credential, because a network listener cannot inherit the "socket holder =
user" invariant.

## 3. The four pieces

### 3.1 Network gateway on the reading daemon

A second listener serving the exact same routes as the Unix socket — same
handlers, same envelope, same invocation store. Not a fork of the server:
`daemon-server.ts` gains a second `Bun.serve` whose requests flow into the
same route table, differing only in the authorization gate (§3.2).

- Off by default. Enabled by an explicit setting; the desktop app is the
  place that turns it on (settings are shell truth, `settings.rs`).
- Binds conservatively: the tailnet interface address when one is
  detectable, else loopback-only (useful with any tunnel the user brings).
  Never `0.0.0.0` silently.
- The stream keeps `idleTimeout: 0` semantics — canvas streams are quiet
  between revisions by design; mobile networks will additionally want
  keepalive pings, which can ride the existing envelope as a new
  no-op line type only if real devices prove the need (measure first).
- The 64 KiB rpc / 1 MiB response bounds from `uds.rs` are good bounds for
  the network arm too; adopt them server-side on this listener.

### 3.2 A user credential (the new concept)

Today `authorizationFor()` treats *absence* of an Authorization header as
full user authority, and a Bearer token as a *narrowing* to one agent
(`daemon-server.ts:184-211`). That is correct for a user-private socket and
fatal for a network port. The network listener inverts the default:

- **No credential → refused.** The network arm answers only requests
  bearing a valid *user credential* — a new, long-lived, per-device pairing
  token, stored hashed on the daemon side exactly as agent tokens already
  are (digest, never the raw credential, per the invocation-store
  discipline).
- Pairing is physical-presence-shaped: the desktop app mints a device token
  and shows it as a QR code; the phone scans it. Revocation is a settings
  list on the desktop app ("Brian's phone — revoke").
- Agent tokens remain agent tokens; a session credential presented on the
  network arm keeps its existing narrow scope. The two namespaces stay
  disjoint, as the invocation store already requires.
- Transport privacy (D1, decided): the overlay encrypts and authenticates
  the *machine*; the token then authenticates the *device's Tend app*. Both
  layers are mandatory, and both work from anywhere the phone has internet
  — a tailnet is an overlay that follows the device, not a LAN. The Mac
  exposes nothing to the public internet: an attacker must first be inside
  the overlay and then hold a paired credential. Tend-owned TLS on a
  publicly forwarded port was considered for "away from home" and
  rejected — it is the weaker posture (a listener the whole internet can
  reach, plus certificate custody Tend would newly own), not the more
  capable one.

### 3.3 The mobile client and app shell

- `createNetworkTendClient(baseUrl, credential)` — a fourth
  `TendClientPort` implementation over plain `fetch` +
  `ReadableStream` NDJSON. The strict decoding rules of
  `daemon-channel-client.ts:308-405` (envelope shape, sequence discipline,
  buildId match, stale-stream rejection) port directly; the Bun-specific
  `{unix}` fetch option is the only part that doesn't travel.
- A mobile entry (`ui/mobile.html` + `main-mobile.tsx`) composing the
  existing `<TendApp>` with the network client and stub implementations of
  the four native ports (appearance → media queries, visibility → no-op,
  directory suggestions → server-provided or hidden, external links →
  `window.open`). The browser harness (`visual.html`, `dataset.shell`
  gating) proves running outside Tauri is already a supported state.
- **The daemon serves the mobile app itself**: a `GET /app/*` static arm on
  the network listener serving the built mobile bundle. This dissolves the
  version-skew problem — the client is always the same build as the daemon
  that served it, so `hello`'s exact `TEND_BUILD_ID` match holds by
  construction, and "install" on the phone is Add to Home Screen (PWA).
  Brian's phone is Android (D2), which makes the PWA unusually capable:
  installed PWAs on Android Chrome get real Web Push notifications and
  first-class home-screen install — the two limits that usually force a
  native shell on iOS don't apply. A Tauri 2 Android shell
  (`gen/android` is uninitialized today) is the committed eventual native
  target, wrapping the same web app when OS integration beyond the PWA's
  reach is wanted; an iOS shell is possible later but not planned for.
- Presentation: v1 reuses the shipped UI with a responsive pass (the board
  becomes a vertical station list; focus view is already card-and-stage
  shaped and fits a phone naturally). No forked component tree — same
  `tend-ui.tsx`, same view bundles, which also means authored station
  views render on the phone unchanged.

### 3.4 Terminal take-over (implemented 2026-09-04)

The desktop still runs the trusted `sessions.attach` argv in its native PTY.
The phone's generic attachment transport asks the daemon to resolve that same
command and hold a PTY using Bun 1.3.5. When the session lives on another
machine, its existing recorded SSH attach command joins that machine. The
phone executes no program: xterm renders streamed bytes and sends keystrokes
and dimensions. A shell retains the user's normal permissions on its owning
machine, including files and programs outside Tend.

`POST /v1/attachments/open` accepts a session ID, fresh random lease ID and
terminal dimensions; its response is NDJSON terminal output. The `write`,
`resize`, and `close` endpoints carry that lease. These are ephemeral attachment
transport operations, not additional SDK verbs. Gateway authentication and
origin checks precede every operation, and the lease is bound to the paired
device. Agent credentials cannot use the attachment transport on the socket.
No endpoint accepts an executable, argv, environment, or arbitrary shell command.

The daemon owns cancellation and child reaping, including stream disconnect,
slow readers, pending command resolution, and shutdown. It admits at most 16
attachments (8 per device), retains admission during process cleanup, bounds
input to 8 KiB per write and queued output to 256 KiB, and sends a quiet
heartbeat every 20 seconds through the gateway's revocation guard. Closing the
viewer terminates only its attach client, preserving the underlying session.
Touch terminals expose Escape, Tab, interrupt, arrows, a Control modifier, and
keyboard focus; the existing shared renderer remains the terminal UI.

**Take-over is in v1 (D3, decided).** Interacting with agents — reading
the live pi conversation and typing into it — is the point of the app,
not a comfort; v1 is not shipped until the phone can open a session's
terminal. Cards, draws, actions, and mail land first (M2) because
everything else depends on the client and credential anyway, but M3 is a
v1 milestone, not a v2 aspiration. The wire route is still designed so
the *desktop* app could eventually use it too (one attach
implementation, two renderers) rather than as a mobile special.

## 4. Milestones

- **M0 — proof of wire (a day-scale spike).** Dev-only TCP listener flag on
  the daemon, loopback; point the existing browser harness at it from
  desktop Safari; see the real merged canvas render and a verb round-trip.
  No auth yet, never leaves the machine. Kills the riskiest unknowns
  (streaming fetch of NDJSON in WebKit, CSP, view-bundle loading over
  network) for almost no code.
- **M1 — the credential.** Device tokens: mint/revoke in desktop settings,
  QR pairing, hashed storage, network arm refuses without one. The
  security review gate for everything after.
- **M2 — the phone app.** Network client port, mobile entry, stub ports,
  daemon-served PWA, responsive pass. Exit: Brian's phone on the tailnet
  shows the live canvas, sends a session a message, dispatches an action,
  spawns and archives a session — Mac lid open, hands off.
- **M3 — take-over (v1-required, D3).** Daemon-hosted PTY + byte
  streaming + xterm.js. Separately reviewable; nothing in M0–M2 depends
  on it, but v1 = M0 through M3 — the app is not "shipped" at M2.
- **M4 — creature comforts.** Push notifications (greenfield — no
  notification code exists anywhere today; Web Push to the installed
  Android PWA is the first cut and may be all that's needed), reconnect
  polish on network flap using the supervisor's retry-ladder pattern.
- **M5 — the native Android shell (committed, D2).** Tauri 2 Android
  target (`gen/android` bootstrap) wrapping the same app and client;
  earns its keep with whatever the PWA can't reach (richer notification
  actions, share targets, OS-level quick tiles). Sequenced after M3 so
  the shell wraps a feature-complete app.
- **M6 — one shell (implemented 2026-09-04).** `native/tend-shell/` is one
  crate for macOS, Android, and iOS. `src/desktop/` owns daemon supervision,
  the Unix-socket bridge, board streaming, and attachments. `src/connection/`
  owns the seal, line keeper, and local proxy shared across platforms. Mobile
  dependencies and capabilities exclude desktop supervision. App-specific
  configuration and bootstrap pages stay in `apps/desktop/` and `apps/mobile/`.
  The daemon retains the TypeScript end of the seal and interop tests retain
  the wire contract. Desktop tests and Android/iOS target compilation pass;
  this cleanup does not install or publish an APK/IPA or replace the daily driver.

Gates per milestone, as mainline: `bun test`, `bun run check-types`,
`cargo test` in `native/tend-shell/`, zero failures. The walking-skeleton
discipline extends: M2 lands with a test that runs the real network
listener through the real network client into rendered React, the same way
`walking-skeleton.test.ts` pins the socket today.

## 5. Decisions

- **D1 — trust model. DECIDED 2026-08-16 (Brian): must work away from
  home, and must be secure.** Both requirements point the same way: a
  WireGuard-class overlay (Tailscale is the ready-made choice; Headscale
  or plain WireGuard substitute freely — Tend only assumes "the daemon's
  bind address is reachable from the phone") *plus* the device pairing
  token, both mandatory. The overlay is what makes "leave home" work —
  it follows the phone onto cellular and foreign networks with end-to-end
  encryption while the Mac remains unreachable from the public internet.
  Publicly exposing a Tend TLS port (forwarding/DDNS) is rejected as the
  strictly weaker posture. §3.2 carries the enforcement detail.
- **D2 — shell. DECIDED 2026-08-16 (Brian): PWA first since it's simpler;
  eventual native app, Android — Brian uses Android.** The daemon-served
  PWA is v1 (skew-proof, no store, no `gen/*` bootstrap), and Android
  keeps it capable in the interim (Web Push, real install). The native
  Tauri 2 Android shell is a committed later milestone, not a maybe: it
  wraps the same web app and the same network client, so nothing in
  M0–M3 is throwaway. iOS is unplanned.
- **D3 — terminal timing. DECIDED 2026-08-16 (Brian): v1 without
  take-over is not acceptable — interacting with agents is the point.**
  M3 is inside v1; the app is not shipped until the phone can open a
  session's live pi terminal and type into it. Mail/actions (M2) remain
  the first interaction surface to land, but they are a milestone, not
  the finish line. §3.4 carries the design.
- **D4 — gateway custody. DECIDED 2026-08-16: second listener inside the
  daemon process.** Brian's lean was sidecar ("more controlled,
  overworks the daemon less"), resolved after discussion: the load of
  one phone client is negligible next to the desktop stream and agent
  RPCs the daemon already serves, and — decisive — the device-token
  check cannot be delegated. The socket's "no header = full user
  authority" rule means a sidecar proxying to it would hold total
  authority itself, adding a second security-critical process while
  isolating nothing. The daemon validates the credential either way, so
  the in-daemon listener is strictly fewer parts. Brian's control
  instinct is honored structurally: the network arm is off by default,
  bound-limited (§3.1), and shares the daemon's shutdown custody. A
  sidecar remains a reversible refactor if crash-isolation evidence
  ever demands it — same "revisit with concrete pressure" posture as
  architecture.md §9.
- **D5 — mobile presentation. DECIDED 2026-08-16 (Brian): responsive
  board.** A responsive pass over the existing board and focus views; no
  phone-first fork. Same `tend-ui.tsx`, same view bundles, so authored
  station views render unchanged.

## 6. Non-goals

- No cloud relay, no Tend-hosted service, no accounts.
- No hosting on the phone, ever — not even "just this small loop."
- No second wire dialect: the network listener serves the same envelope,
  same procedures, same bounds; a request a desktop client could not make
  is a request Mobile may not make (mobile-only routes like §3.4's attach
  must be designed as wire citizens, not phone specials).
- No auth changes on the Unix socket: local trust stays filesystem trust.

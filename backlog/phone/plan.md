# The phone and the iPad: the build plan

Written 23 November 2026. The why, what comes over from the old app, and the
decisions that are Brian's are in [`spec.md`](spec.md). Built so far:
PHONE-1 to PHONE-7, RELAY-1 to RELAY-4, and PHONE-8 for iOS. PHONE-9 is
written and was run in part: what it could not see is under it.

A block is one piece that can be built, checked and merged alone. Each says
what it proves (true after it, and not before), what it keeps, and the check
that shows both. A check for new behaviour is written first and seen to
fail. "Old" paths are on `backup/main-before-gardens`: read there, copied on
purpose, trimmed, with their tests.

The blocks are written to the leans in the spec. Where a decision of
Brian's would change a block, the block says so.

## Order

```text
PHONE-1 ─┐
PHONE-2 ─┴─ PHONE-3 → PHONE-4 ─┬─ PHONE-5
                                └─ PHONE-6 → PHONE-7 → PHONE-8 → PHONE-9
PHONE-9 → PHONE-10 → PHONE-11 → PHONE-12
```

PHONE-1 and PHONE-2 need no decision and touch no file another lane
changes. PHONE-10 to PHONE-12 each need Brian's word when reached.

## The relay and the seal

### PHONE-1. The relay comes over

- **Changes:** `apps/relay`: the core that pairs a daemon's line with a
  phone's, the program that runs it on this Mac, and the Worker that runs
  it on Cloudflare. The relay's wire in `packages/protocol`.
- **Proves:** a daemon claims a route named by its own public key and
  proves it holds the key. A phone's bytes pass through unread. The relay
  keeps nothing. At most 32 lines on a route, 8 not yet admitted, and a
  line whose backlog passes its bound is closed.
- **Keeps:** nothing in the daemon or the app changes.
- **Check:** the relay's own tests, in process. The Worker's test runs a
  local Worker with no account; if it needs a dependency that is not
  installed, it is left out and said so.
- **Old:** `apps/relay`, `packages/protocol/src/route-relay-wire.ts`.
- **Built on 23 November.** The relay is `apps/relay/src`: `core.ts`, the
  program (`program.ts`, `main.ts`) and the Worker (`worker.ts`, with its
  alarm). Its wire is `packages/protocol/src/relay.ts` and `keys.ts`.
  - **Run it on this Mac:** `bun apps/relay/src/main.ts --port <n>`. It
    listens on this machine only unless `--host` says otherwise; the old
    one listened on every network. It prints the address it listens on.
    A relay told to listen beyond this machine refuses to start without
    `--public-url`.
  - **The address a claim is signed for** comes from the relay's own
    settings: the public address when one is given, else the address it
    listens on. It is never read from a request's headers. The first
    build read them, so a relay in the middle could have had a daemon's
    signature for its own name accepted here; fixed the same day.
  - **Bounds.** A frame is at most 4 MiB and a pipe's backlog 8 MiB each
    way. The old ones (about 15 MB and 30 MB) could not fit in a Worker's
    memory with 32 pipes. A line that sends a larger frame is closed. A
    line that drops what the relay sends it is closed too, so bytes are
    never lost in silence.
  - **The hello** no longer carries a version or a list of doors. The
    relay is shared, and a version check belongs to the two ends.
  - **The Worker** is named `tend-gardens-door`, and its settings hold no
    account, domain or name. It takes its public address from the
    request's address, which Cloudflare sets to a host name routed to the
    Worker, and not from a header a caller writes.
  - **Left behind:** the Fly deployment, any list of who may use the
    relay, the build stamp and the cutover floor.
  - **Not proved:** the Worker on Cloudflare itself. Its test of a local
    Worker is left out: it needs `wrangler` as a declared dependency.
    Waking from hibernation and the frame bound are tested without one;
    answering a first request is not. PHONE-10 proves it.
  - **For PHONE-3:** the daemon must send a ping more often than every 60
    seconds, since a Worker cannot ping. A newer claim of a route takes it
    over and closes the older line with code 4410, which the redial must
    not fight. The batcher of acks did not come over and is needed there.
- **Ticket:** PHN-01.

### PHONE-2. The seal

- **Changes:** the seal and its framing, in `packages/protocol`. Crypto and
  randomness are taken from `packages/world`, which gains them with a
  controlled one for tests.
- **Proves:** both ends agree on keys. A wrong fingerprint is refused. A
  frame out of order or repeated breaks the line.
- **Check:** the seal's tests against the copied cases
  (`seal-framing-cases.json`).
- **Old:** `apps/daemon/src/phone/seal.ts`, `seal-framing*`.
- **Built on 23 November.** The seal is `packages/protocol/src/seal.ts`,
  one module for both ends. The copied cases pass unchanged, and the new
  seal and the old one shook hands in both directions, so the bytes on the
  wire are the same.
  - **`packages/world` gained `crypto`:** making keys, agreeing, signing
    and checking, hashing, and sealing. It landed first, since the relay's
    claim needs signatures.
  - **Real keys come from the platform's own generator.** The controlled
    world draws its keys from seeded randomness, so a test's keys are the
    same every run.
  - **Tested:** a wrong fingerprint, a frame changed, repeated, out of
    order or sent back to its sender, and a relay that swaps a key for its
    mirror are each refused.
  - **Renamed:** the old "home" seal is the daemon's seal. The text keys
    are derived from did not change.
- **Ticket:** PHN-01.

### RELAY-1. A relay that records everything learns nothing

Brian's rule of 23 November: the line through a relay is sealed end to
end, and a relay reads no data.

- **Changes:** tests and the list they hold, nothing a phone or a daemon
  does. `apps/daemon/src/phone/relay-reads-nothing.test.ts`, `told.ts`
  and `told.test.ts`.
- **Proves:** a relay that keeps every address dialled and every frame it
  carries, on both doors, holds none of: the pairing code, a phone's
  name, key or id, the daemon's private keys, a sealed line's session,
  the challenge a daemon sets a phone, what a phone asks, the answer, the
  data stream, a refusal's words, the app's credential. A relay that
  changes a bit of a frame, drops one, sends one twice or swaps two
  breaks the line at that frame, and nothing of it is served.
- **Keeps:** the seal and the relay's wire, byte for byte.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **What a daemon tells a relay is a closed list,** `TOLD` in
    `told.ts`: 27 fixed sentences and 8 close codes. A sentence made
    from anything a phone or a person wrote does not compile. Each is
    made to happen in `told.test.ts`, except two that no phone or relay
    can cause (the seal failing to seal, a claim that cannot be signed).
  - **The proof checks values, not kinds:** each address dialled is the
    route's address and nothing more, and every field of every control a
    daemon or a phone sends is compared with what it must be.
  - **What a relay does see** is written out in `apps/relay/README.md`:
    the route and the daemon's route key, each handshake's public keys
    and the daemon's fingerprint, each frame's length, time and
    direction, whether a phone has proved itself, pings, and how each
    line ended.
  - **A frame's length can give away which call was made.** Frames are
    not padded by this block, as in the old app and its Rust version.
    Brian ruled on 24 November to pad them: that is RELAY-3, below.
  - **Not proved here:** the relay in the proof is `core.ts` with test
    glue in place of `program.ts` and `worker.ts`. The real program is
    run at PHONE-9, the Worker on Cloudflare at PHONE-10.
- **Needs:** PHONE-4. **Ticket:** PHN-01.

### RELAY-2. Your own relay, on any computer

Brian's rules of 23 November: no sign-in, no coupling to Cloudflare, and
instructions a person can follow on a computer of their own.

- **Changes:** `apps/relay/README.md`, `apps/relay/Dockerfile`, the root
  script `bun run relay`, and a check in `tooling/check-boundaries.ts`.
- **Proves:** `bun run relay --port 8080` starts a relay from a copy of
  the repository with nothing else installed. The container image holds
  exactly the files the relay imports and installs nothing. Only
  `worker.ts` and `alarm.ts` may name Cloudflare; any other file under
  `apps/relay` that does fails `bun run check-deps`. Every command and
  every sentence the instructions quote from the app is checked against
  the code (`readme.test.ts`).
- **Keeps:** the relay's code. No default relay: a daemon dials the one
  written in its settings.
- **Old:** `apps/relay/README.md`, `Dockerfile` and `run-local.sh`, left
  behind when PHONE-1 brought the relay over.
- **The Mac's phone settings point at it** (since later on 24
  November). With no relay written they say "A phone reaches this
  machine through a relay. Tend runs no relay for you.", the one
  command that starts one, that a phone reaches a relay only over
  https, and a press, "How to run a relay". A refused address is said
  beside the field. The press opens the instructions on GitHub, since
  an installed app has no copy of the repository: it works only while
  that repository can be read by whoever presses. The old app had a
  built-in relay and no words about running your own, so there was
  nothing to bring over.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **Accounts:** Tend has none and no sign-in of its own. A route is a
    key; a phone pairs by a link and a code. Where a relay is hosted
    needs what that host needs: nothing for a computer of your own, a
    Tailscale account for a tailnet, a domain name for a public name, a
    Cloudflare account for the Worker.
  - **Run here:** the program, and the image built and run with a daemon
    on this Mac pointed at it. **Not run here,** written from each
    one's documentation: Tailscale `serve`, Caddy, and the Cloudflare
    deploy.
  - **A phone reaches a relay over `https` only** (decision F38), so a
    computer at home needs Tailscale or Caddy in front. The instructions
    give both.
- **Needs:** PHONE-1. **Ticket:** PHN-01.

### RELAY-3. A sealed frame is one of a few sizes

Brian's ruling of 24 November: "this is worth it, let's add it."

- **Changes:** `packages/protocol/src/seal.ts`, for both ends. Before a
  frame is sealed, what is said is followed by one byte, `0x80`, and
  zeros up to the next size: 256 bytes, 1 KiB, 4 KiB, then every 16 KiB,
  up to the largest frame a route carries. The other end takes them off.
  The seal is version 2, and its keys are drawn under "tend seal v2".
- **Proves:** frames of any length inside one size are one length to a
  relay. Three calls by other paths, with other inputs and answers, are
  as many frames of one length: 272 bytes, the smallest size and its tag.
  What was sealed opens as it was, whatever bytes it ends in.
- **Keeps:** the handshake's lengths, 86 and 147 bytes; the cipher, the
  curve and the counters. The 16 bytes a relay sees per frame are still
  the tag.
- **Not kept:** a phone app on version 1 is refused at the handshake
  ("not a hello this seal knows"). No phone app has shipped.
- **Check:** `packages/protocol/src/seal.test.ts`;
  `apps/daemon/src/phone/relay-reads-nothing.test.ts`;
  `apps/daemon/src/phone/told.test.ts`.
- **Built on 24 November,** reviewed by an agent that did not build it,
  and fixed.
  - **Why sizes and not a salt:** the seal already has fresh keys per
    line and a counter per frame, so no two frames share bytes. What
    showed was length, and a salt does not change a length.
  - **Why fixed sizes and not random filling:** a phone makes the same
    calls again and again, so a relay averages random filling away.
  - **What a relay can still tell:** how many frames passed, when, which
    way, and a large answer or a busy stream from a small one, to the
    nearest size. Pairing is a longer frame than proving. By size alone
    it cannot tell one short call from another. The relay's README says
    so.
  - **What it costs:** a small frame is 272 bytes where it was about a
    hundred. A full piece of a body fills its size exactly, so only a
    large body's last piece is filled out. An answer between 16 and
    32 KiB can double.
  - **A request carries at most 7 MiB,** where it carried 8: the largest
    one, sealed, now fits a pipe's backlog with none of it read. At 8 it
    overran the backlog by a few hundred bytes, before padding too.
  - **A frame with no end mark breaks the line,** in words that are on
    the closed list a relay is told.
  - **The bytes are pinned:** a test holds what goes under the cipher and
    the label the keys are drawn under.
- **Needs:** RELAY-1. **Ticket:** PHN-01.

### RELAY-4. The seal holds against a quantum computer

Brian's rulings of 9 December: X-Wing, noble on both ends, ML-DSA-65 for
every signature, and no pairing need survive: the phone is in alpha and has
no users.

- **Changes:** the seal is version 3, a three-message handshake. The phone
  says hello with a one-time X-Wing key (X25519 with ML-KEM-768) and the
  daemon's fingerprint (1237 bytes). The daemon welcomes it with its own
  X-Wing key and a secret sealed to the phone's key (2337 bytes). The phone
  finishes with a secret sealed to the daemon's key (1121 bytes). Both
  secrets and the whole handshake draw the keys each way and the session,
  under "tend seal v3"; the daemon's first sealed frame, the challenge, is
  its proof that it holds its key. The route claim, a pairing and a proof
  are signed with ML-DSA-65 (`/3.` in each message). Keys are 32-byte
  seeds; `@noble/post-quantum` makes them, because WebKit has no ML-KEM or
  ML-DSA. It sits in `packages/world/src/post-quantum.ts`.
- **Proves:** every attack test of RELAY-3 and of the hostile relay holds on
  the new seal. The session is a secret: no digest of what a relay carried
  names it, where before it was the SHA-256 of the handshake, which a relay
  could work out. Pairing and proving are one size, 16 KiB.
- **Keeps:** AES-256-GCM, the counters and the sizes; the relay carries
  bytes as before.
- **Not kept:** every pairing and the daemon's keys from before. The daemon
  keeps its phone files under `phone/seal-3`, named for the seal, so a daemon
  that ran an older seal starts with fresh keys and no paired phones, and
  its old files are left where they were.
- **The relay installs nothing:** the program checks claims with Bun's own
  ML-DSA-65 (`systemVerifying` in `packages/world/src/crypto.ts`) and takes
  its clock from `real-clock.ts`, so its image still holds no
  `node_modules`. The Worker bundles noble.
- **Check:** `packages/protocol/src/seal.test.ts`;
  `packages/protocol/src/phone.test.ts`; `packages/world/src/crypto.test.ts`;
  `apps/daemon/src/phone/hostile-relay.test.ts`;
  `apps/daemon/src/phone/relay-reads-nothing.test.ts`;
  `apps/relay/src/image.test.ts`; `apps/relay/src/readme.test.ts`.
- **Needs:** RELAY-3.

## The daemon

### PHONE-3. A daemon answers on a sealed line

- **Changes:** `packages/world` gains a line out to the network (a
  WebSocket), real and controlled. The daemon dials the relay, claims its
  route, and answers sealed requests by calling its one front door
  (`apps/daemon/src/serve`). Off unless turned on.
- **Proves:** a daemon on the controlled world, with the relay in process,
  answers its health to a sealed client and refuses a procedure of the
  app's from a client that has not paired. A line that drops is dialled
  again on a ladder. With the phone off the daemon dials nothing.
- **Keeps:** the socket and the app are untouched.
- **Check:** a test beside the sealed door in `apps/daemon/src/phone`.
- **Old:** `relay-link.ts`, `sealed-door.ts`, `sealed-line.test.ts`.
- **Built on 23 November,** in `apps/daemon/src/phone`: the link to the
  relay (`link.ts`), the door a sealed line comes through (`door.ts`),
  and the owner that follows the settings (`index.ts`).
  - **The seal names its session:** `session` is the base64url SHA-256
    of the handshake (the phone's hello, the daemon's static point, the
    daemon's point for this line). Both ends work out the same one. The
    bytes of the seal on the wire did not change.
  - **A stranger reaches one thing:** the daemon's health, as a GET with
    no body and no credential. A stranger that declares a body has its
    line closed before a byte is held.
  - **The daemon holds its own bounds,** whatever the relay does: no
    pipe is taken before the relay's hello and the claim's acceptance;
    at most 32 pipes on the route and 8 not yet proved, with an extra
    one answered by a close; more than 8 MiB unread on a pipe closes it;
    16 requests at a time on a line; a request's body comes in pieces of
    1 MiB up to 7 MiB (8 MiB before RELAY-3), and an aborted one gives
    back what it held.
  - **The link:** a ping every 25 seconds. One claim is signed per line,
    and a second challenge closes it. A dial is given up after 10
    seconds. A line that drops is dialled again after 1, 2, 4, 8, 16,
    then 30 seconds, and the ladder starts over only once a line has
    lived through one ping. A newer claim of the route (code 4410) stops
    the link and is not fought. What a relay says is kept to 300
    characters.
  - **Bug found against a real socket:** the relay's first words could
    arrive before the dial finished and were dropped, so the daemon sat
    on "dialling". The controlled line had hidden it; both are fixed.
- **Needs:** PHONE-1, PHONE-2. **Ticket:** PHN-02.

### PHONE-4. Pairing and devices

- **Changes:** a code to pair with, good for ten minutes and five tries. A
  phone proves a key of its own and is kept as a device, with its name and
  when it was last seen. A device is revoked. A new key makes every phone
  pair again. A paired phone calls as the person, through the doors the app
  uses.
- **Proves:** a phone pairs once; the code is then spent. An old code and a
  sixth try are refused in words. A revoked phone's line ends at once and
  its next call is refused.
- **If Brian rules "every machine at once"** (decision 1): this block also
  sends the devices to each linked machine, and grows by the old grant
  sync.
- **If Brian rules "read only"** (decision 6): the door a phone calls
  through opens only the readings.
- **Check:** tests beside the gateway in `apps/daemon/src/phone`.
- **Old:** `phone-gateway.ts`, `device-sessions.ts`, and their tests,
  trimmed hard.
- **Built on 23 November,** to F1, F6 and F10 of the decisions: one
  daemon, a short list of calls, the person as caller.
  - **The code** is 8 characters of A to Z and 2 to 7, good for ten
    minutes and five wrong tries, kept in memory only. How the last one
    ended is kept: used (by which phone), spent by wrong tries, or run
    out of time.
  - **A phone proves itself by signing,** with a key of its own, and no
    cookie. To pair it signs
    `tend-phone-pair/2.<fingerprint>.<session>.<code>.<challenge>`; on
    every later line it signs
    `tend-phone-line/2.<fingerprint>.<session>.<challenge>`. The
    challenge is 32 fresh bytes for each line. Because the session is
    signed, a proof passed on from another sealed line is refused, even
    by someone holding a copy of the daemon's own keys. PHONE-6's client
    signs the same two messages.
  - **A device** is named by the fingerprint of its key. Its name may
    not hold control or direction characters; a name another phone has
    gets a number after it ("iPhone 2"); the same key pairing again keeps
    its name. When it was last seen is written at most once a minute.
    Every write of the list goes through one chain, so a revoke cannot
    be undone by a late write.
  - **Revoking** ends that phone's open lines at once, and each call
    checks again that the device is still held. A new key forgets every
    device.
  - **What a paired phone may call** is one list, `PHONE_CALLS` in
    `apps/daemon/src/serve/index.ts`: read the Tendies, a Tendy's state,
    transcript and draft, and the asks; say or steer words to a Tendy
    and keep a draft; answer or dismiss an ask. With them, the data
    stream and the live line. Nothing that starts or ends a Tendy, and
    nothing of settings, secrets, files, terminals or machines.
  - **Keys at rest:** `keys.json` and `devices.json` in the daemon's
    `phone` folder, readable by you alone. A Tendy's shell runs as you,
    so it can read them; no Safety rule covers them. See the decisions,
    F25.
- **Needs:** PHONE-3. **Ticket:** PHN-02.

### PHONE-5. Settings shows the phone

- **Changes:** under a machine in settings: the phone on or off, the
  relay's address, the code to pair as a QR code and as a link, and the
  paired devices, each with when it was last seen and a way to revoke it.
- **Proves:** from the Mac's window, a phone is paired with the daemon of a
  linked machine, across the link. Each state has words: off, dialling,
  the relay refused, waiting for a phone, paired.
- **Check:** the view model on its own; the page through its rendered
  words; one test with two daemons. Demo.
- **Built on 23 November.** Under a machine: "The phone" on or off
  (`phone.on`), the relay's address (`phone.relay`), the pairing code as
  a QR code and a link (`tend-gardens://pair?relay=…&route=…&code=…&seal=…`),
  and the paired phones, each with when it was last seen and a Revoke.
  - **A relay over plain `http` is taken only on this machine**
    (`127.0.0.1`, `::1`, `localhost`); anywhere else it must be `https`.
    A kept address that would be refused now is shown as kept and not
    dialled, with why.
  - **A phone that cannot start says why** (an unreadable key file, a
    failed write) and follows the next change of its setting.
  - **A code that ended says how,** where the code was, with the press
    that makes a new one.
  - **The QR code is drawn by Tend's own encoder**
    (`packages/protocol/src/qr.ts`: byte mode, level M, versions 1 to
    10), since no dependency may be added. Apple's own QR reader
    (CoreImage, on this Mac) read the drawn code back to the exact link,
    in light and in dark. A phone's camera has not read it yet; PHONE-9
    does that.
  - **Seen with a relay on this Mac** (`bun apps/relay/src/main.ts
    --port 8787`) and a throwaway daemon: off, on with no address, a
    plain `http` address elsewhere refused in words, "Waiting for a
    phone.", and a pairing code with its QR code and link. Not seen: a
    phone pairing, which needs PHONE-6. The demo is owed.
- **Needs:** PHONE-4. **Ticket:** PHN-02.

## The app on a phone

### PHONE-6. The client over the relay

- **Changes:** one more adapter of `packages/client`: calls, the data
  stream and the live line, sealed, through the relay. It re-seals and
  reads again from the start when the line returns. It checks the wire's
  mark (decision 5).
- **Proves:** the app's calls and its data stream work end to end against
  PHONE-4 over the relay. A line cut mid-stream comes back with nothing
  lost and nothing twice. A daemon on another wire gives one sentence that
  says which side is behind.
- **Check:** a test beside the adapter, with the relay in process.
- **Built on 24 November,** reviewed twice by agents that did not build
  it (the line and pairing; then what the page offers), and fixed.
  - **The adapter** is `relayClient` in `packages/client/src/relay.ts`,
    and pairing is `pairFrom` in `pairing.ts`. The page chooses its
    client once, in `apps/app/src/main.tsx`: the window's on the Mac,
    this one in the phone app.
  - **The wire's mark** is worked out by code from the protocol itself
    (`WIRE_MARK` in `packages/protocol/src/wire.ts`): every shape, the
    calls a phone may make, the seal's cases and the line's bounds. A
    daemon says its mark with its health, and a phone reads it through
    the sealed line before it proves its key. When they differ the phone
    says which side is older and what to install; it does not try.
  - **A line that drops is dialled again** after 1, 2, 4, 8, 16, then
    every 30 seconds, and "Try now" starts it at once. The ladder starts
    over only once a line has stayed up a while or answered a call. A
    call in flight at the cut answers "unreachable" and is never sent
    twice; a stream is read again from the start, so nothing is lost and
    nothing comes twice.
  - **A relay cannot unpair a phone or put words on its screen.** A
    close that a relay carries is not sealed, so it is only ever a
    reason to dial again, said in the phone's own words. Only the
    daemon's sealed answer says a phone is no longer paired.
  - **A pairing link is not trusted** (decision F34). One over 4096
    bytes, or one that does not read, is refused before anything is
    dialled. With a pairing kept, a link never replaces it by itself.
  - **What the phone keeps** is one record in the web view's storage:
    its own signing key, the daemon's key and route, and the relay. Not
    in the Keychain: the phone app asks its shell two things only (F30).
    "Forget this pairing" removes it.
  - **A request is at most 7 MiB.** A larger one is refused on the phone
    in words, and the line stays up.
  - **Proved through a relay that records everything,** from both ends:
    `apps/daemon/src/phone/relay-reads-nothing.test.ts` with a test
    phone, and `tests/phone/through-the-relay.test.ts` with the real
    client. Both use one recording relay,
    `apps/relay/test-support/recording.ts`.
  - **Run by hand,** in a browser set to a phone, through the real relay
    program (`bun run relay --port 8787`) and a daemon under a scratch
    folder: paired from a link, the garden opened, the page reopened
    with its pairing kept, the relay stopped ("The relay cannot be
    reached … Try now") and started again (the garden came back).
  - **A link never pairs by itself** (since later on 24 November,
    after an automatic security review of the push; decision F34).
    Every link is offered first, whether the shell handed it over or
    it was pasted: a sheet shows the pairing code the link carries,
    drawn as the Mac draws it beside its QR code, and the relay's
    host, and says "If your Mac is not showing this code, close
    this." Nothing is dialled until "Pair with this Mac" is pressed.
    A second link that arrives while one is being paired waits on
    screen and is never overwritten.
  - **A phone removes itself from the Mac's list.** One more call a
    phone may make, `phone.unpair`, with no input: it removes the
    device that proved that very line and nothing else, whatever the
    phone sends, and the Mac then ends the line. "Forget this
    pairing" asks the Mac first, for at most five seconds, and
    forgets either way; only when the Mac did not confirm does the
    phone say "The Mac did not confirm, so it may still list this
    phone: revoke it there if it does."
  - **Pairing in place of a kept pairing** removes the phone from the
    Mac it was paired with before, once the new pairing is kept and
    never before, so a pairing that fails leaves the old one whole.
    The offer says so: "The pairing it has now is then removed from
    its Mac."
  - **Reviewed by an agent that did not build it.** It found that a
    line whose unpairing lost a race with Revoke stayed open and kept
    streaming; such a line is now ended with the revoked words.
  - **What a relay sees of an unpairing:** five frames of the padded
    size every small call has, then the line ending. It can tell that
    a phone left on that line, not which phone.
  - **The wire's mark moved,** since the calls a phone may make are in
    it.
  - **Left:** when two links arrive seconds apart and the first one
    fails while the second is on screen, the first one's failure is
    not said. Not on a device.
- **Needs:** PHONE-4. **Ticket:** PHN-03.

### PHONE-7. The page fits a phone

- **Changes:** the mark that says phone, tablet or desktop is set from the
  screen. On a phone: one pane, opening on the list of Tendies, then a
  Tendy's conversation with the composer; asks answered in place; the
  720px floor lifted; safe areas, the keyboard, and touch targets. The
  pairing, unreachable and outdated screens. On a tablet: the list beside
  the conversation.
- **Proves:** at 390 by 844 and at 820 by 1180 the four first screens of
  the spec work with touch alone. At the Mac's sizes nothing changes.
- **Check:** the app's own tests of what is rendered at each mark; WebKit
  screenshots in light and dark. Demo.
- **Old:** `packages/kit/src/screen.ts`, `phone-page-viewport.ts`,
  `PairedRoot.tsx`, as references.
- **The layout half was built on 23 November,** ahead of PHONE-6, since
  it needs no relay: the page is the same page over the socket. The
  pairing, unreachable and outdated screens wait for PHONE-6.
  - **The rule** is one function, `screenOf` in
    `apps/app/src/screen/screen.ts`. A screen with no touch is a desktop,
    whatever its width, and nothing changes there. With touch: up to
    699px wide is a phone, one pane at a time; from 700px it is a tablet,
    one pane at a time until 960px and the list beside the conversation
    from there. An iPad held upright (820px) is one pane; turned on its
    side it shows both.
  - **A phone starts on the list,** with the Tendy that was left open
    marked and its garden open around it. Where to start is decided once
    the page has loaded: before that the width a phone reports is not its
    own, and a Tendy was drawn for a frame.
  - **One back,** at the top of a Tendy's page, returns to the list where
    it was left.
  - **A Tendy's page** stays at its bottom as what is above grows and as
    the keyboard opens, with the composer above the keyboard.
  - **An ask's choices** wrap whole and are a finger's height; its
    own-words field too.
  - **On touch** a garden's row says its state in words under its name,
    the row's actions are behind "···", and every menu scrolls inside the
    room it has.
  - **Proved:** the app's own tests at each kind of screen, and
    screenshots at 390 by 844, 820 by 1180 and 1180 by 820 in a browser
    set to touch. Not yet in the simulator, and not on a device.
  - **Left:** settings on a phone gets a pass of its own (the Appearance
    switch is cut off, and "Settings" is headed twice). A phone's or an
    iPad's own back gesture or button is not wired to the page's back;
    that belongs with the shell in PHONE-8. On a phone the "Grows in"
    list covers the menu it opened from, for lack of room beside it. The
    composer's own pop-ups are not bounded to the room they have.
- **The rest was built on 24 November,** with PHONE-6.
  - **With no pairing kept** the phone app opens on the pairing screen:
    what to do on the Mac, a field to paste a link, each step of pairing
    with the relay's host named, and each way it can end with what to do
    next.
  - **When the line is down** a sheet over what was on screen says why,
    when it dials again, and the one press that fits. The garden keeps
    showing what it last had.
  - **When the wires differ** one sentence says which side is older and
    what to install.
  - **The first version reads, sends a message and answers asks**
    (decision F36). What a phone may not call is not drawn there and not
    asked for: starting, renaming and ending Tendies, the terminal, the
    program picker and Attach, Stop, going back and compacting,
    arranging a board, a board's page and its presses, comments on a
    page, the archive, downloads, reconnecting a machine, and the Mac's
    settings. A refusal that happens anyway reads "This is done on the
    Mac."
  - **A region a phone may not read leaves no hole:** the other regions
    close up. A drawing keeps its words and loses its presses. A slash
    command that is not offered is not suggested and, typed anyway, is
    sent to the Tendy as words, as any unknown command is. A tab whose
    Tendy was archived says "‹name› has ended." and offers nothing.
  - **The review found the first build still asked** for calls a phone
    may not make (an archived Tendy's tab, a board's page, a drawn
    press, `/compact`, the R key, "Retry", kept tabs). The proof
    now counts calls at the client: through the relay, no call outside
    the phone's list is sent, whatever the page draws.
  - **One owner:** the client the page chose says what may be called,
    and that is resolved once into what the page offers (`OFFERS` and
    `offeredBy` in `packages/view/src/offered.ts`), handed down from the
    app's root. No part of the page asks whether it is on a phone, and a
    part drawn with nothing handed down fails instead of offering
    everything. **A new call the page makes goes into that table,** or
    its test fails.
  - **Safe areas** are on the app's own column, so the out-of-reach
    banner and the refusal strip clear the status bar and the home bar.
  - **A Mac with no Home** shows "Home is not started on the Mac yet"
    and how to start it there, and opens the garden by itself once Home
    exists.
  - **Settings on a phone** is "This phone" alone: the name it paired
    under, the relay it goes through, and "Forget this pairing".
  - **Proved:** the app's own tests, with every HTTP request refused, as
    the phone app's own rules refuse them; and my look at 390 by 844 and
    820 by 1180, light and dark. Demo owed with PHONE-9.
- **Needs:** PHONE-6. **Ticket:** PHN-03.

### PHONE-8. The phone shell builds for the simulator

- **Changes:** a Tauri shell for iOS and Android that bundles the page,
  named "Tend Gardens" with an id of its own (decision 2). It opens the
  pairing link (decision 7). The script that builds for the iOS simulator
  and refuses a build whose settings lack what the app needs.
- **Proves:** the app starts in the iOS simulator and shows the pairing
  screen.
- **Check:** the script's own checks; the app started in the simulator.
- **Needs Brian's word:** new dependencies. `AGENTS.md` says none without
  it.
- **Old:** `native/tend-shell` (`mobile.rs`, the iOS and Android
  settings), `apps/mobile/build-ios-sim.sh`. Not `env.sh`, which commits a
  team's id.
- **Built on 23 November, for iOS,** ahead of the page's pairing screen
  (PHONE-7), to the decisions F4, F12, F30 and F31. Android follows.
  - **One crate, two builds.** `native/shell` builds the Mac's window and
    the phone app. The phone app has no daemon, no bridge to a socket and
    no updater. Its page may ask the shell two things and nothing else:
    `shell_kind`, which answers `"phone"`, and `opened_link`, which
    answers the `tend-gardens://` link the app was opened with, once, or
    nothing. A newer link replaces a waiting one; a link of another
    scheme, or one over 4096 bytes, is never kept. Each build lists only
    its own commands.
  - **No dependency was added.** An opened link comes from Tauri's own
    event. The crate also builds as a static library now, which Tauri's
    iOS build needs; the Mac app is unchanged.
  - **The app:** "Tend Gardens", `dev.tend.gardens`, iPhone and iPad, the
    link scheme `tend-gardens`, Tend's leaf as its icon. Out of the app
    only WebSockets go: `wss:` anywhere, `ws:` to this device alone.
  - **Three commands,** in the new `apps/phone`:
    `bun run build:phone-sim` builds the page and the app and prints
    where the app is; `bun run start:phone-sim iphone` (or `ipad`) makes
    the simulator device if it is missing, starts it, installs and starts
    the app; `bun run open:phone-sim iphone '<link>'` opens a link in it.
    The devices are Tend Gardens' own, "Tend Gardens iPhone" and "Tend
    Gardens iPad"; no other device is touched and none is erased.
  - **The build refuses, in words,** an app that is not the one meant: a
    wrong id or name; no `tend-gardens` link; not built for both iPhone
    and iPad; an iPad that cannot turn; anything under App Transport
    Security but local networking; any permission asked for (the camera
    among them); running in the background; an Apple team named in the
    project (refused before the build, so no keychain is reached) or in
    the signature.
  - **Seen:** the app starts on both devices and draws the page's "The
    daemon is not reachable" state, since the page on `main` does not yet
    know it is on a phone. A made-up pairing link reaches iOS, which asks
    "Open in 'Tend Gardens'?".
  - **Not seen yet:** the link reaching the page in the running app (the
    Rust tests prove the hand-off; the tap on "Open" is made in PHONE-9),
    and a start through a link while the app is not running.
  - **Left:** the app says version 1.0.0, not the Mac's. A start that
    fails closes the app with nothing on screen. A link the page follows
    out of the app does nothing on the phone.
  - **Android will need:** `cdylib` among the crate's kinds; its own
    project, settings and link scheme; its own rule for the page's
    address, which Android serves from another one; the phone's
    permissions opened to it; an emulator start in `apps/phone`.
- **Needs:** PHONE-7. **Ticket:** PHN-04.

### PHONE-9. End to end in the simulator

- **Changes:** nothing new. A scenario, written down so it can be run
  again.
- **Proves:** with a relay and a throwaway daemon on this Mac, the app in
  the simulator pairs through the link, reads Home, sends words to a Tendy
  on a stand-in program and reads its answer, and answers an ask. Put away
  and brought back, it reads on.
- **Check:** the scenario under `tests/by-hand`, with screenshots. Demo.
- **Written and run on 24 November,** from `main` at `39d8090e97`, by an
  agent that built none of the app; I looked at its screenshots.
  - **The scenario** is `tests/by-hand/phone-in-the-simulator.md`. One
    script beside it sets up the Mac's side under a scratch folder (a
    daemon, the relay program, Home, a Builder on the stand-in program,
    the phone turned on) and prints a pairing link. A second runs
    script in the app's page through Web Inspector, which is how the
    page is read, typed into and pressed.
  - **Seen on the iPhone:** the pairing screen at a cold start; each
    step of pairing said with the relay's host, then Home; Home as the
    Mac lists it; words sent and the stand-in's answer read, the words
    arriving as typed; an ask shown and answered with "Yes", and the
    answer arriving; put away and brought back with no second pairing;
    ended and started again with the pairing kept; the relay stopped
    ("The relay cannot be reached", when it dials again, "Try now") and
    back by itself about 12 seconds after the relay returned; "Forget
    this pairing". The iPad upright. Light and dark on both.
  - **Not seen, and why:** nothing here can tap outside the page or
    turn a device. So the link handed over by the shell has never been
    seen past iOS's own "Open in Tend Gardens?" prompt (pairing went
    through the page's paste field), a second link while paired was
    not reached, and the iPad on its side was not looked at. Each needs
    a person at the Simulator app. Presses were made by script, not by
    touch, so a press covered by something else would not have shown;
    the keyboard never opened.
  - **Found, and taken into the follow-ups:** an old code is refused in
    the daemon's words ("start pairing again in the daemon's
    settings"); the conversation does not follow words that arrive
    while the app is away; a lighter strip sits at the home bar in
    light mode; the iPad says "Pair this phone"; Settings is headed
    twice.
  - **To run again** after the follow-ups land: pairing by a link now
    needs a press in the page ("Pair with this Mac"), which the
    scenario can make.
  - **What it found is built (24 November),** and seen again in the
    simulator where a script can reach it.
    - **A refused pairing is said in words true for whoever reads
      them.** A code that is wrong, too old, or refused after five
      wrong guesses "no longer works"; none is said to be used. The
      phone adds one sentence of what to do, owned in one place: "On
      your Mac, open Settings, then This machine, then The phone, and
      make a new pairing code."
    - **A phone whose Mac never answers can forget its pairing.** The
      screen shown before the line has ever been up offers "Forget this
      pairing" beside "Try now". A simulator that still held a pairing
      with a daemon long gone had no way out but removing the app.
    - **A conversation that followed its newest row follows again when
      shown,** so words that arrived while the app was away are read at
      the bottom, on the Mac's window too.
    - **The ground under the home bar is the screen's own,** so no
      lighter strip shows in light mode.
    - **An iPad says iPad** wherever the app names the device it runs
      on, and Settings on a phone is headed once, one column the width
      of the screen.
    - **No sentence a person reads on a phone says "daemon" or
      "line".** The Mac "could not answer that"; a phone "has not been
      paired with this Mac"; the line to the Mac "is down".
    - **The sentences both ends compare as text are part of the wire's
      mark,** so a phone and a Mac that disagree on one meet as two
      versions, not as a refusal nobody can read.
    - **Seen in the simulator:** the words for a wrong code; a Tendy's
      page following after the app was away; no strip at the home bar;
      "Pair this iPad with Tend"; Settings with one title. **By tests
      only:** the words for a used code and for no code, and "Forget
      this pairing" on the screen of a Mac that never answers.
  - **Demo owed.**
- **Needs:** PHONE-5, PHONE-8. **Ticket:** PHN-04.

## Real services, each on Brian's word

### PHONE-10. A deployed relay

- **Changes:** the Worker deployed under its own name (decision 3).
- **Proves:** it answers its health, and a daemon on this Mac claims a
  route through it.
- **Needs Brian:** his Cloudflare sign-in and his word.
- **Ticket:** PHN-05.

### PHONE-11. The devbox

- **Changes:** the phone is turned on for the devbox's daemon, which dials
  the deployed relay.
- **Proves:** the app in the simulator, paired with the devbox, reads Home
  and a Tendy on the devbox through the relay, with the Mac's daemon
  stopped too.
- **Needs Brian:** the devbox linked from Tend Gardens, which he has
  allowed for this test.
- **Needs:** PHONE-10. **Ticket:** PHN-05.

### PHONE-12. A real iPad and a real phone

- **Changes:** signed builds for the iPad and iPhone and for Android
  (decision 4), and the pass over the tablet's layout on the device.
- **Needs Brian:** his Apple team for signing, and the devices.
- **Ticket:** PHN-05.

## Later, and not blocks yet

Push notifications. The terminal on a phone. The board as a canvas on the
iPad, with freehand drawing. A phone that holds more than one pairing.

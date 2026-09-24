# LD-10b pairing and shared-relay security audit

2026-09-24. Automatic machine phone doors remain OFF. This reviews the local
LD-10b branch at 01ab5dbb plus the machine pairing guard under review. It is
not evidence for lifting the D038 gate.

## Current authority and paths

The desktop-only devices.pair procedure in daemon transport requires the user
caller and refuses device and agent callers. The home gateway also mints a code
on enable and rekey. PhoneSettings renders a QR from the home gateway status
URL and code. The QR names the home route and seal fingerprint. The machine
gateway has no home identity; its carried pairing route returns 404, and the
relay closes a machine that tries to publish a pairing-code digest. This audit
added a direct machine gateway refusal test for mintCode and pair, since those
methods previously had no machine-role guard even though the carried route
refused pairing.

The bundled mobile launcher still accepts a typed code, calls the relay's
global pair-lookup endpoint, and navigates to a home page with that code in
the fragment. The relay allows this lookup from any origin and returns the
first active home with the matching digest. MobilePairingScreen also offers
native open_code, and usePhoneCredential creates a browser key before sending
the code to the home. This is a second key-creation route with no trusted QR
or pinned home fingerprint. It violates Brian's QR-only ruling. The scanner
must consume a complete trusted-installation QR; typed lookup must cease to
be a pairing entry point. Existing pairing UI copy explicitly advertises
typing the code and must change with that flow.

The relay authenticates a machine enrollment against the declared
installation's live home token and generation, then fences the machine by
installation and route id plus its own secret. The native selected catalog
binds machines to the saved home installation, and separate installations get
separate local proxy ports. These checks reduce accidental cross-installation
routing but need one two-installation end-to-end refusal proof. Pair lookup is
global rather than scoped to a trusted installation QR.

Within one installation, the native proxy keeps home and machines in the same
local browser origin. A selected machine currently serves its own app shell
and authored view code through that proxy. Such code can reach the phone's
non-extractable signing key in the origin and ask it to sign a home or peer
machine nonce. Route and fingerprint audience binding cannot constrain script
that controls the requested audience. D038's 2026-09-24 option-1 ruling
requires a trusted bundled shell, machine-only canonical API data, and opaque
sandboxed authored views with an action-only bridge. None is proven by the
current local LD-10b stack; this is the blocking peer-machine gap.

## Refusal tests required before opening the automatic door

1. QR issuer: desktop-owned home can mint, while a device, agent, relay page,
   and machine gateway cannot mint an invitation or add a phone key. Keep the
   machine carried route 404 and relay machine-code close checks.
2. Typed fallback: a complete typed code, with or without a relay lookup
   answer, never reaches key creation or a pairing page. A scanned QR names
   exactly one installation, home route, code, and pin; a changed pin or
   installation fails before a key is created.
3. Cross-installation relay: two homes and two machines share one relay. A
   home B bearer cannot enroll, rotate, or authenticate a machine under A;
   A's phone cannot receive B's forwarded bytes, nonce, cookie, or grant. A
   reused code must not select a different tenant through global lookup.
4. Peer-machine signer: code and authored views supplied by machine A cannot
   read or invoke the installation key to answer a home or machine B nonce.
   The native door must serve trusted bundle assets, deny machine HTML and
   script paths, and run views in an opaque sandbox with only bounded actions.
5. Grant authority: a B installation token, machine route, and projection
   cannot mutate A's durable grant owner; offline revoke stays pending for A
   until A acknowledges the exact revision and digest. A stale replay and an
   uncertain write never produce a false acknowledgment.

Current tests cover the home desktop procedure guard, direct machine route
404, relay machine-code refusal, route-audience proof, native catalog group,
and scoped grant-token/durable-ACK behavior individually. A peer token,
installation id, or machine id is refused by the machine grant owner. They do not prove
the two-installation and peer-machine scenarios above. The typed fallback
and peer-machine scenarios are expected to fail against current code. Keep
those red proofs before implementing the trusted bundle, sandbox, and QR-only
flow; do not treat isolated route tests as release proof.

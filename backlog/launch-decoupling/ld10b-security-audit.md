# LD-10b pairing and shared-relay security audit

2026-09-24. Automatic machine phone doors remain OFF. This reviews the local
LD-10b branch through its QR-only and public relay lookup changes. It is not
evidence for lifting the D038 gate.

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

The bundled launcher now accepts only a complete home QR with a code and seal
fingerprint for initial pairing. Native `open_line` arms a one-use,
120-second invitation only after selecting the matching pinned home route.
The home page can consume it once on that same local native door. A bare
fragment alone cannot create a key. The code-entry UI, native `open_code`
handoff, and public `/pair-lookup` routes on both relay hosts are gone; the
Settings screen shows only a scannable QR once the away link exists. The home
gateway no longer sends the live pairing code's digest to the shared relay;
the under-40-bit code space made that digest an unnecessary offline target.
Focused launcher, native intent, phone credential, Settings, gateway, and Bun
relay tests pass. The relay core's global lookup helper is removed, and both
public runtimes return 404 for `/pair-lookup`.

The relay authenticates a machine enrollment against the declared
installation's live home token and generation, then fences the machine by
installation and route id plus its own secret. Review found that a shipped
shared relay could let another home reclaim the same public installation id
after the original disconnected, then enroll an attacker machine. A red-first
takeover test reproduced this. Machine enrollment, machine authentication,
and restored machine sockets now require a home ownership fence; Bun opens
one from explicit `TEND_RELAY_HOME_FENCE_PATH`, and Worker's sticky home-fence
mode must be explicitly enabled. Fly and the default Worker leave machine
doors closed. An empty home fence still trusts its first claimant, so an
existing unfenced deployment needs trusted owner-first migration before
turning the machine door on.

The native selected catalog
binds machines to the saved home installation, and separate installations get
separate local proxy ports. These checks reduce accidental cross-installation
routing. A core test proves same machine route ids under two installations
keep different secrets and route sealed bytes separately. A real Bun relay
test now keeps both homes live and refuses each home's bearer for the other's
machine enrollment, then accepts each exact owner. The native/Chromium fixture
also selects a foreign machine with the same raw route id as the first
installation's machine: it keeps the foreign home's separate origin, finds
no first-installation phone key, and receives 401 on its protected API. These
now include a real-process Bun relay test with two machine gateways using
the same raw route id under different installations. Each accepts only its
own P-256 phone grant and nonce, rejects the other's session cookie, and
streams only its own hosted context id. The test uses raw sealed clients;
native phone and signed-package proof remain separate. Its relay fixture
supplies both durable home and machine fence ports, as the shipped machine
door requires; the previous Mac-off test's missing home fence made that
test time out even when the endpoint code was correct. The older
`tests/acceptance/phone/audience-binding.test.ts` fixture had the same
missing ports; with them it proves all eight home/A/B audience cases again.

Within one installation, the native proxy keeps home and machines in the same
local browser origin. The LD-10b branch already implements D038 option 1:
native proxy.rs answers machine shell and asset paths from trusted_app's
generated mobile bundle, admits machine API data only on canonical /v1/
paths, rejects active content types, and hands authored view bytes to an
opaque allow-scripts frame with a bounded action-only message bridge.
Unit tests cover route and MIME refusals, frame sandbox and message shape. A
missing or ambiguous isolation marker in the trusted bundle now returns 503
instead of serving a page that would default to home-view loading. The
`native/tend-shell/tests/home.ts --browser-acceptance` fixture now runs a
malicious machine view through the real native Held/proxy, bundled shell,
Chromium and production React RegionView's isolated frame/bridge. It cannot
read the phone vault, call the
parent signer for home or peer machine, reach the nonce, or send a forged
sign message through the bridge. The same exact view bytes sign for both
audiences when deliberately imported into a separate trusted-origin page,
so the attack is live. Machine HTML/JS/SVG answers are refused by the proxy.
The test-only trusted entry mounts production `RegionView` and the page client;
the malicious bundle crosses the sealed API as text, exactly one bounded
same-context action succeeds, and a forged sign port message is ignored. The
same-raw-route foreign installation still has a separate origin with no key.
This is Chromium over production native Held/proxy, not a signed mobile
package run.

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
   reused code must not select a different tenant. Public lookup stays 404.
4. Peer-machine signer: the native/browser fixture now mounts production
   React RegionView and proves a malicious machine A view cannot invoke the
   key for home or machine B through the trusted-asset route, active-content
   refusal, and opaque action-only frame. Repeat on a signed phone package
   before treating automatic failover as released.
5. Grant authority: a B installation token, machine route, and projection
   cannot mutate A's durable grant owner; offline revoke stays pending for A
   until A acknowledges the exact revision and digest. A stale replay and an
   uncertain write never produce a false acknowledgment.

Current tests cover the home desktop procedure guard, direct machine route
404, relay machine-code refusal, route-audience proof, native catalog group,
and scoped grant-token/durable-ACK behavior individually. A peer token,
installation id, or machine id is refused by the machine grant owner. The
home now persists exact revision+digest ACKs and reports pending per machine,
including previously enrolled endpoints with no managed capability. A stale
or uncertain ACK cannot clear pending. The tests cover cross-home enrollment,
foreign same-route origin separation, two raw sealed phone sessions with
per-home grants/nonces/cookies/context streams, and the production
RegionView/native-bridge malicious-view attack. A signed mobile package run
remains open.
The sealed home pairing route now requires a P-256 public key before it tests
the code; direct HTTP LAN pairing retains legacy bearer compatibility. The
QR code itself remains a short-lived bearer secret: possession of it can
authorize a raw sealed client to register its own key. The native pin protects
the official phone flow from relay substitution but cannot prove a camera was
used. A machine page cannot publish a home/machine catalog from the paired
React app; native catalog admission still checks the selected home. This
defense does not replace the integrated malicious-machine proof.
The QR-only code path has focused coverage, and the native/browser malicious
machine seam passes with a positive adversarial control. Keep the automatic
gate closed until the grant lease and activation/recovery are operational,
the real Linux user service proves its transient lifecycle, and a signed
mobile package completes Mac-off pairing, revocation and failover checks.

# Tend Mobile — first run

The mobile app combines the home and its enrolled machines in one installation
view. Each source comes directly from its owning daemon over a sealed line;
each machine must be awake to serve its own stations. The home owns pairing
and the trusted machine catalog. Saved machine routes remain usable while the
home is unavailable.

## Pair with the mobile app

1. Install the Tend mobile launcher for your platform.
2. On a trusted Mac or Linux computer with Tend installed, enable Settings › Connections
   and wait for the relay connection. Only that installation can show a pairing QR.
3. In the installed mobile app, scan that QR. Its secret expires after ten minutes
   and can be used once. The QR names the home's route (`/r/<route>/`) and its key
   fingerprint; the native app pins that route before creating its device key.
   A typed code or relay page cannot start pairing.
4. The app opens the home and the enrolled machine routes together. A dropped
   line reconnects independently; an unavailable machine keeps its last view
   marked unavailable while other machines remain usable.

A browser opening `https://<relay>/r/<route>` gets install-the-app and
scan-the-QR guidance only. The relay does not forward a phone page, API, asset
or conversation. Adding that guidance page to the home screen does not install
the mobile app.

Settings › Connections can revoke a paired device. **New key** replaces the seal key,
drops existing phone connections and requires pairing again. The native launcher
keeps its selected destination; machine routes and pairing authority are distinct.
For an enrolled machine that is offline, a revoke remains pending for that
machine until it durably acknowledges the new grant revision; the home does
not report it as revoked there early.
See [Mobile connections](mobile-connections.md) before changing a machine route.
A machine endpoint without a seal key refuses a pipe; there is no plaintext fallback.

## Choose a relay

Settings › Connections contains the relay origin. The default is the app's own
Worker, `wss://tend-door.tend-relay.workers.dev`. Enter another relay's `wss://…`
origin to reconnect through it, or clear the field to restore the default; the
relay status beside the field says whether the daemon reached it. Three hosts
ship — the Cloudflare Worker, Bun on Fly.io or a container, and Bun on a machine
of your own — each deployed with one command; see
[Choose a host](../apps/relay/README.md#choose-a-host).

The relay reads no door: it cannot decrypt sealed application content, and no
route carries anything in plaintext. It sees route ids, claim outcomes, network
addresses, timing and frame sizes; the Worker host's observability keeps logs of
that metadata on the deploying account. Choose an operator you trust with it —
which may be you.

## Direct connections and troubleshooting

Settings › Connections and `tend gateway` show the current relay status,
fingerprint and connection lines. The paired app reads its line through
`GET /v1/lines`; it is the relay's `/r/<route>/pipe` line, and it carries sealed
bytes only. The LAN and IPv6 `/pipe` listeners still exist in the gateway but
ship off, so a phone reaches the daemon through the relay alone.

Signing, deployed relay checks and physical-device acceptance remain separate
release verification steps.

Mobile terminal take-over uses the daemon-owned attachment transport. Its commands
run on the session's recorded machine; the phone renders output and sends input.

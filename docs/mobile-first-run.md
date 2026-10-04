# Tend Mobile — first run

The mobile app renders the selected daemon. That computer must be awake and its
Tend daemon reachable. The desktop gateway dials out to the relay; the mobile app
uses a sealed connection through that relay or directly over the LAN.

## Pair with the mobile app

1. Install the Tend mobile launcher for your platform.
2. On the computer, enable Settings › Connections and wait for the relay connection.
3. In the mobile app, scan the pairing QR. Its invitation expires after ten
   minutes and can be used once. The QR includes the daemon's seal-key
   fingerprint; the app pins it before opening the sealed connection. There is
   no typed-code fallback: a lookup result cannot establish this trust.
   On later launches, the app reopens its exact saved trusted connection.
4. Keep the computer awake. A dropped line reconnects; an unavailable computer
   produces a connection error until it returns.

A browser opening a relay page gets installation and scan-QR guidance only.
The relay does not forward a phone page, API, asset or conversation in plaintext.
Adding that guidance page to the home screen does not install the mobile app.
Direct LAN page access remains available separately from the sealed launcher.

Settings › Connections can revoke a paired device. **New key** replaces the seal key,
drops existing phone connections and requires pairing again. The native launcher
keeps its selected destination; machine routes and pairing authority are distinct.
See [Mobile connections](mobile-connections.md) before changing a machine route.
A machine endpoint without a seal key refuses a pipe; there is no plaintext fallback.

## Choose a relay

Settings › Connections contains the relay URL. The default is the app's own Worker,
`wss://tend-relay.tend-relay.workers.dev/hosts`. Enter another relay's
`wss://…/hosts` URL to reconnect through it, or clear the field to restore the
default; the relay status beside the field says whether the daemon reached it.
Three hosts ship — the Cloudflare Worker, Bun on Fly.io or a container, and Bun
on a machine of your own for a LAN or a Tailscale network — each deployed with
one command; see [Choose a host](../apps/relay/README.md#choose-a-host).

The relay reads no door: it cannot decrypt sealed application content, and no
route carries anything in plaintext. It sees route identifiers, authentication
controls, network addresses, timing and frame sizes, and retains ownership
fences and abuse-control records; the Worker host's observability keeps logs
of that metadata on the deploying account. Choose an operator you trust with
it — which may be you.

## Direct connections and troubleshooting

Settings › Connections and `tend gateway` show the current LAN addresses, relay status,
fingerprint and connection lines. Use those addresses rather than a fixed example
IP. The paired app refreshes its available lines through `GET /v1/lines` and tries
the nearest reachable line. Both the LAN `/pipe` and relay pipe carry sealed bytes.

A local firewall can block the daemon's LAN listener. Check the current gateway's
`/v1/health` endpoint and the operating system's firewall settings when direct
access fails. A working relay connection does not prove that the LAN listener is
reachable. Signing, deployed relay checks and physical-device acceptance remain
separate release verification steps.

Mobile terminal take-over uses the daemon-owned attachment transport. Its commands
run on the session's recorded machine; the phone renders output and sends input.

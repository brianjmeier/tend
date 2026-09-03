# Tend Mobile — first run (written 2026-08-29; the relay added 2026-08-30)

The phone renders the Mac's daemon. Nothing runs on the phone; the Mac must be awake
and Tend.app open. The phone reaches the Mac from anywhere through the Tend relay —
the Mac dials out, nothing is open inbound, and there is nothing to configure: turn
the Phone switch on, scan the QR.

## The seal (2026-09-03)
The QR now carries `#pair=<CODE>&key=<fingerprint>`: the fingerprint of the Mac's
seal key (`gateway.json` › `seal`, minted at first run). A phone that pins it can open
a sealed pipe on any line — the relay's `wss://…/h/<id>/pipe`, the arm's own
`ws://<lan>:7420/pipe`, or `ws://[<ipv6>]:7420/pipe` — and nothing in between reads a
byte. `tend gateway` and Settings › Phone show the fingerprint and today's lines; a
paired phone learns them from `GET /v1/lines`. The relay-served *page* still comes from
the relay in the clear; the sealed line is what the launcher's local proxy and any
native client speak. Settings › Phone › "New key" mints a fresh key: every paired phone
is dropped and must scan again. On the relay's page path a phone can hold one home at
a time (its record and key vault are the origin's, not the home's); the launcher has
no such limit.

## The relay is one field
Settings › Phone shows the relay this Mac dials — the app's Cloudflare Worker by
default (`wss://tend-relay.tend-relay.workers.dev/hosts`). Paste another (`wss://…/hosts`,
Fly, a VPS running `relay/relay-entry.ts`, a friend's) and the link redials at once;
clear it to go back to the default. The relay reads nothing on a sealed line, so the
choice is about availability and cost, not privacy.

## The relay, deployed once (a developer's step, not a user's)
`tend/relay/` is a small Bun program. `cd tend/relay && fly launch --copy-config --yes`
(first time) then `fly deploy` — Fly gives TLS and the stable name `tend-relay.fly.dev`,
which the daemon dials by default (`wss://tend-relay.fly.dev/hosts`). The relay stores
nothing; it carries bytes between a phone and the Mac that minted the id in the URL.
Trust: TLS ends at the relay, so the relay sees the bytes — the same posture as Claude
Code's and Codex's remote links. Local development: `relay/run-local.sh` on the LAN and
`echo ws://<address>:7430/hosts > ~/Library/Application\ Support/dev.michiadas.tend/relay.url`
(or `TEND_RELAY_URL`), then relaunch Tend.

## On the Mac, once per build
1. The daemon's network arm listens on `192.168.0.217:7420` once the Phone switch is on
   (Settings › Phone). `tend gateway` prints the same status:
   `/Applications/Tend.app/Contents/MacOS/tend gateway`
2. **macOS's application firewall blocks the ad-hoc-signed daemon** — a TCP connect
   succeeds but no bytes come back (that is the firewall's signature). Allow it:
   `sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add /Applications/Tend.app/Contents/MacOS/tend-daemon`
   `sudo /usr/libexec/ApplicationFirewall/socketfilterfw --unblockapp /Applications/Tend.app/Contents/MacOS/tend-daemon`
   (or System Settings › Network › Firewall › Options… → allow `tend-daemon`). The
   identifier is a per-build hash, so every install needs this again until the sidecar is
   signed with a stable identity.
   Check from the Mac: `curl -s http://192.168.0.217:7420/v1/health` answers JSON.
3. Settings › Phone shows one line for the link (`● connected · 3h`, or why not) and the
   code (`XXXX-XXXX`, 10 minutes, one use) beside its QR — the QR carries the relay
   address, never a private one. "New code" mints another.

## On the phone
- **Any phone or iPad**: scan the QR — it carries the relay address and the code; the
  page pairs itself. Add to Home screen for the PWA.
- **APK** (`tend/launcher/dist/`): open Tend, paste the address the QR carries
  (Settings › Phone shows it under the QR), Open; the shell navigates to the
  daemon-served app; type the code; Pair. Next launches go straight in.
- Revoke a phone from Settings › Phone; the phone falls back to the pairing screen.

## What the phone can do
Home rows → a context's region + sessions → the conversation (send, steer, respond);
a session's `N boards` mark → the whiteboard full-screen (pencil, select, pinch); on a
tablet Home is two columns. Terminals stay "open the app". The desktop draws every
phone stroke on the next snapshot, and vice versa.

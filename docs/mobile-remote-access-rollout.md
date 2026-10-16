# Mobile remote access: rollout, phone release and device checklist

Unit 4 (`integrate`) of the mobile remote access reset. Units 1–3 are one
revision on `feat/mobile-remote-access-reset`; nothing in it ships until every
step below has run in order. The decisions are D050 (one sealed door through a
route relay) and D051 (a machine may remove a phone on its own; only HOME
grants).

## Before the release commit

1. **Set the cutover floor to the release that carries this branch.** The
   floor is declared once, as `TEND_CUTOVER_FLOOR` in
   `packages/protocol/src/wire-vocabulary.ts`; the daemon and CLI import it
   and the Rust shell reads that line through `include_str!`, so that line is
   the only one to change. It reads `0.0.1-alpha.111`: main is at alpha.110,
   and this branch ships in alpha.111 with everything else on main. If the
   release that carries it gets another number, change that
   one line to it. The version bump in `bun run install:local` (on every path,
   a bump or a rerun) and the tagged release's validation refuse a floor above
   the version being released; nothing can tell that the floor is too low, so
   set it before the release commit.
2. **Deploy the route relay.** `wss://tend-door.tend-relay.workers.dev` is the
   built-in origin (`DEFAULT_RELAY_URL` in `apps/daemon/src/phone/relay-link.ts`,
   `RELAY_ORIGIN` in `apps/mobile/bootstrap/launcher.js`). On 2026-10-15 it
   answered Cloudflare 1042: the Worker is not deployed. From `apps/relay/`,
   `bunx wrangler deploy` (after `bunx wrangler login` on the Tend account),
   then confirm `https://tend-door.tend-relay.workers.dev/health` answers
   `{"relay":"tend"}`. The old `tend-relay` Worker keeps serving older builds
   until step 7.

## Rollout order

| Step | Action | Proof it took |
| --- | --- | --- |
| 1 | Release the desktop build that carries the branch, floor set as above. | Settings shows the version; `tend update status` prints it. |
| 2 | Install on the Mac. The first boot past the cutover drops every pre-cutover phone grant and HOME claims its route with its own key. | Settings › Connections shows the new relay origin and no paired devices. |
| 3 | Each devbox re-enrolls through SSH activation (the provisioner retires its pre-cutover phone files and mints its own relay key). | The machine's row on the Mac is connected; its route appears in HOME's catalog. |
| 4 | Install the phone build made from the same source revision (below), then scan a fresh pairing QR on each phone and iPad. | The phone shows HOME and every enrolled machine. |
| 5 | Run the device checklist below. | Every row ticked. |
| 6 | Watch the busy retry for a day of ordinary use (see the checklist row). | No request surfaces "Tend is carrying as many requests as it can right now." |
| 7 | Retire the old `tend-relay` Worker once no installed build dials it. | Its Durable Object namespace sees no endpoint for a week. |

**Rollback.** The relay rolls back by redeploying the route relay Worker; it
holds no secret and no state a redeploy loses beyond live pipes, which the
phone and endpoints redial. It never rolls back past this branch's relay:
daemons from this release on send `pipe-ack` and `pipe-admitted` and phones
send acknowledgement frames on their pipes, which an older relay refuses as
malformed, and an older relay counts no backlog. The daemon never rolls back below the cutover:
`tend rollback`, the updater and devbox artifact selection all refuse a build
older than `TEND_CUTOVER_FLOOR`. A bad release is fixed forward. A phone that
reaches a refused session forgets every saved trust and shows the QR; re-pair
it at HOME.

## Phone release and signing policy

- **One source revision.** The phone build comes from the same commit as the
  desktop release it pairs with. `bun run build:mobile-artifacts` builds the
  APK and the IPA together from one launcher and records the Wry source receipt
  and `SHA256SUMS` beside them; a build that produces only one of the two is
  not published.
- **Local paired builds** (`apps/mobile/build-mobile.sh`): Android's release
  APK is signed with this Mac's Android debug keystore so it installs by file;
  the IPA is development-signed with `APPLE_DEVELOPMENT_TEAM` from
  `apps/mobile/env.sh`. These are for Brian's own devices only.
- **Public builds** go through the signed release pipeline in
  `docs/releases.md` (Android release keystore, App Store Connect distribution
  certificate, TestFlight). No local build is uploaded.
- **The iPad is re-signed before device QA.** A free personal team's install
  lapses after seven days; rerun `tauri ios dev` from `native/tend-shell` with
  the iPad attached (see `apps/mobile/README.md`, "iPad device install") so the
  checklist runs on a fresh signature.
- **Emulator and simulator QA builds** that point the launcher at a local
  relay are made from a patched copy of `launcher.js` outside the tree and are
  never published or installed on a real device.

## Device checklist

The rows the units marked *device*. Unit tests prove each behaviour with an
injected transport; these prove the shipped binaries.

| Row | On the device |
| --- | --- |
| Pairing | A fresh QR pairs the phone and the iPad; a QR from before a re-key, and the same QR scanned twice, are refused. |
| Desktop peer view | On the Mac, a peer's station draws its region inside the sandboxed frame (`/isolated-view.html` from `tauri://localhost`, an opaque origin), and its actions press only that peer's stations; HOME's own stations still import directly. The shell answers the frame page and the files it loads with `Access-Control-Allow-Origin: *` and names `tauri://localhost` beside `'self'` in the frame page's policy; if the frame shows "The trusted isolated frame could not load", one of those files was missed. |
| Topology | The phone reads HOME and two peers; with HOME off it reopens cold and still reads both peers; it never reads a peer through HOME. |
| Revoke at a peer | With HOME off, `tend call devices.revoke id=<device>` on a devbox ends the phone's session there at once; the phone keeps reading HOME's other machines. |
| Revoke at HOME | Revoking at HOME removes the phone from every reachable machine; an unreachable devbox shows pending until it acknowledges. |
| Updating | While a devbox updates, its rows on the phone are frozen and a press waits and lands once the update ends (past two minutes it gives up with the desktop's "is updating to" sentence); while it settles, only its stations still building read "loading N of M" and a press on a live one lands at once. |
| Busy retry | A burst of presses and a terminal stream at once never show the busy sentence; the presses land. `requestsInFlight` counts a parked `sessions.await` as a request, so watch a phone that holds several waits on one connection. |
| Release | The phone's version matches the desktop's; the packaged desktop app reaches ready and exits cleanly. |

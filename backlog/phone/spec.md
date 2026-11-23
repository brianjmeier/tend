# The phone and the iPad reach Tend Gardens

Written 23 November 2026. What gets built, block by block, is in
[`plan.md`](plan.md).

## Why

Brian, 23 November: "update the mobile apps (ipad and mobile). Make sure the
relay to the devbox also works and test it through the simulator". Asked how,
he chose "Build it for Gardens now". That ends the ruling of 11 November,
"The phone comes later".

Tend Gardens has no phone app, no relay and no phone gateway today. The old
ones left `main` with the old app on 20 November and are kept whole on
`backup/main-before-gardens`. This is a port of what was good in them, not a
restore.

## What the old path was

Paths here are on `backup/main-before-gardens`.

- **The app** was Tauri on iOS and Android: a web view around the same page
  the Mac shows (`native/tend-shell`, `apps/mobile`). The phone added a
  pairing screen, an "outdated" screen, a one-pane layout and keyboard
  handling.
- **The relay** (`apps/relay`) passes sealed bytes between a phone and a
  daemon and keeps nothing. A route is named by the daemon's own public key,
  and the daemon proves it holds that key to claim it. It ran as a
  Cloudflare Worker (`tend-door`) and as a local program for tests.
- **The seal** (`apps/daemon/src/phone/seal.ts`) encrypts the line end to
  end, so the relay cannot read it.
- **Pairing** was a short code shown as a QR code in settings. It expired
  after ten minutes or five wrong tries. The phone proved a key of its own,
  and each paired device could be revoked.
- **Reaching the devbox** was the expensive part. The phone talked to the
  Mac and to every machine at once. Home sent each machine the list of
  paired phones, and each machine opened its own route. That was about 6,000
  lines, and most of the phone's recorded regressions came from it.
- **The version rule:** a phone on one version refused a daemon on another.
  Every Mac release needed a phone build from the same commit.

## What comes over, and what is left behind

| Piece | What happens to it |
|---|---|
| The relay | Copied and trimmed. It already keeps nothing. |
| The seal | Copied. Randomness and crypto come from `packages/world`. |
| The daemon's line to the relay | Copied and trimmed, run inside the daemon's one runtime. |
| The sealed door | Written new. It turns a phone's request into the same request the app makes and calls the daemon's one front door (`apps/daemon/src/serve`). No phone-only dialect. |
| Pairing, devices, revoke | Copied and trimmed. |
| Sending paired phones to every machine | **Left behind.** See decision 1. |
| The client over the relay | Written new, as one more adapter of `packages/client` beside the socket and the browser ones. |
| The phone's screens | Pairing and outdated screens copied and trimmed. |
| The page on a small screen | Written new. See "The page is not ready". |
| The phone shell and its build scripts | Copied and trimmed. |
| Push notifications | Later. The old app had none. |

**The page is not ready.** The marks for a phone exist in
`apps/app/src/design-system.css` and nothing sets them. The page has a floor
of 720px, dialogs with fixed widths, and a shell built around panes and
tabs. "Making them responsive is the easy part" does not hold for the shell:
it needs a one-pane layout of its own.

## What a phone can do first

1. Pair, and say plainly when it cannot reach the daemon or is outdated.
2. The list of Tendies with each one's state and what needs you.
3. One Tendy's conversation, whole, with the composer.
4. Answer an ask.

Left to the Mac at first: panes, own windows, the board as a canvas (its
regions show as a list), settings beyond the phone's own, the folder picker
and the palette.

## Decisions that are Brian's

Each has my lean. Asked on 23 November, Brian answered "continue until you
are done, let me know of all the decisions you make with a file". So each
is taken at its lean, and written with what it costs to change in
[`../decisions-2026-11-23.md`](../decisions-2026-11-23.md). They stay his to
overrule.

1. **Which daemon the phone talks to.**
   - (a) One daemon you choose when you pair: the QR code is shown in that
     machine's settings. Tend Gardens already joins its daemons' data both
     ways, so through the devbox's daemon the phone sees everything, and it
     works while the Mac sleeps. The Mac's own Tendies show as away then.
   - (b) Every machine at once, the old way, with the paired phones sent to
     each machine.
   - **Lean (a).** It is what makes the old 6,000 lines unnecessary.
2. **A separate app, or a replacement.**
   - (a) A new app, "Tend Gardens", with its own id and icon, beside the
     daily one on the phone and the iPad.
   - (b) Take over the daily phone app.
   - **Lean (a),** as on the Mac.
3. **Which relay.**
   - (a) A relay of its own, deployed as a new Worker.
   - (b) The daily one, `tend-door`. Routes cannot collide, but a change to
     the wire on one side would break the other.
   - **Lean (a).** Tests use a relay run on this Mac. Deploying one needs
     your Cloudflare sign-in and your word.
4. **Which devices, and in what order.** My notes say your phone is an
   Android and your tablet an iPad. You asked for the simulator, which is
   iOS.
   - **Lean:** the iPad and iPhone build first, proved in the iOS simulator;
     the Android build right after, proved in the Android emulator.
5. **The version rule.**
   Every install on the Mac takes the next version (`0.1.1`, `0.1.2`).
   - (a) The phone works only with a daemon on its own version, as before.
     Every install on the Mac then needs the phone and the iPad rebuilt
     and installed again before they work.
   - (b) The phone works with any daemon that speaks the same wire. The
     wire's mark is worked out by code from `packages/protocol` when the
     app is built, so nobody has to remember to change it. An install that
     does not change the wire leaves the phone working.
   - **Lean (b),** with the outdated screen saying which side is behind.
6. **What the first version can do.**
   - (a) Read only.
   - (b) Read, send a message, answer asks.
   - (c) Everything, the terminal included. The old plan had the terminal
     in the first version.
   - **Lean (b).**
7. **How a phone pairs.**
   - (a) The QR code holds a link. The phone's own camera opens it in the
     app. The same link can be sent to the phone another way.
   - (b) A scanner inside the app, as before.
   - **Lean (a).** The simulator has no camera, and (a) needs no camera
     permission and no scanner dependency.
8. **Push notifications.** **Lean: later.** They need Apple's and Google's
   push services and a place that keeps device tokens, which the relay does
   not do today.

**Your word is also needed for:** new dependencies of the phone shell
(`AGENTS.md` says none without it), deploying the relay, signing with your
Apple identity, and putting a build on a real phone or iPad.

## Leans I took, on what is not a product choice

- The seal runs in TypeScript inside the page, not in Rust behind a local
  proxy. That drops about 3,500 lines of Rust. Its risk is in the plan.
- A paired phone calls as you, through the same doors the app uses. If you
  choose read-only, the door narrows; there is no new kind of caller.
- Turning the phone on is a setting of the machine whose daemon answers.
- No file says "station"; every copied file is renamed to pass
  `bun run check-tree`.

## What is most likely to go wrong

1. **iOS drops the line when the app is put away.** Each return re-seals
   and reads the data from the start. The client over the relay is built
   and tested for that from the first block that has one.
2. **The phone falls out of step with the Mac.** Decision 5 and how the
   phone builds are signed decide whether it is usable day to day. A free
   Apple team's build expires after seven days.
3. **The page is a bigger job than it looks.** See "The page is not ready".
4. **The devbox may not reach the relay.** Nobody has checked its way out.
   And when the Mac puts a new build on the devbox, that daemon restarts
   and the phone's line drops and returns.

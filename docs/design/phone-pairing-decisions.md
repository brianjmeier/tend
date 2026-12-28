# Phone pairing build: decisions

The screens are built, in `apps/app/src/phone/pairing-screen.tsx`; commit `88016fe208` last held the page they were designed on, `docs/design/phone-pairing.html`. This file records every choice the build made that the design page left open, with the reason. Rulings are marked **ruled**; the rest are leans taken to keep building, open to change.

## Rulings

- **ruled** Same Wi-Fi discovery, code as a password (CPace) for typed codes.
- **ruled** The phone searches the Wi-Fi the moment the unpaired app opens, never on a press.
- **ruled** The computer announces itself all the time while the phone is switched on, not only while a code is live.
- **ruled** A confirm on both sides: the phone lists computers, both screens show the same number, Pair is pressed on the computer and Yes on the phone. Without the Yes, a fake computer on the Wi-Fi announcing your computer's name could admit the phone with nobody pressing anything.
- **ruled** Typing a code stays.
- **ruled** Tendy peeks over one card; the wordmark has the sprout T; the windy loader shows on every wait.

## Handshake

1. **The number is committed before it is revealed.** A number built only from (seal, session, phone key) can be ground: a fake computer in the middle moves last and can retry its randomness until the numbers match, about 10⁶ tries in seconds. So the phone first sends a hash of a fresh random value Np with its key, the computer answers with its own fresh Nd, then the phone reveals Np. Number = 6 digits from derive(seal, session, phone key, Np, Nd). This is how Bluetooth numeric comparison works.
2. **Waiting for a person gets its own bound.** Both sides close a line that has not proved itself within 30 s (`PROVE_MS`). Once a valid ask is accepted, the wait for Pair is bounded separately at 2 minutes on both sides.
3. **Strangers on the Wi-Fi.** Anyone who can reach the relay can ask. Leans:
   - one pending ask per computer; a second ask while one waits is refused with "the computer is answering another phone";
   - "Not this phone" quiets that phone key for 10 minutes;
   - minting a new key per ask is free, so the computer also accepts at most 5 asks per 10 minutes in total, then refuses until the window passes.
4. **Typed code: CPace on ristretto255**, the seal session as its session id, the computer's fingerprint bound in. Both sides send a confirmation tag. The phone must check the computer's tag before it keeps the pairing, because a fingerprint learned over the Wi-Fi proves nothing on its own. A try is spent when the computer sends its share, so aborting gives no free guess. The 5-try budget and 10-minute life stay.
5. **Which computer a typed code goes to.** The announcement carries a flag while a code is live. The phone sends the code only to computers with a live code; with several, it tries each in turn (a computer without a live code refuses without spending a try).
6. **Scanned codes keep today's path.** The link on the computer's screen carries the seal, so the code there is the proof: no number, no confirm on the computer.
7. **The pairing line stays open** and becomes the phone's first live line, instead of closing and dialling again.
8. **Wire.** The new kinds move the wire mark, so a phone and computer on different versions stop at the version check, as today. A paired phone and computer upgrade together.

## Announcing

9. **Bonjour service `_tend._tcp`**, published with macOS's own `dns-sd`, no new dependency. The text record carries the relay origin, route, seal fingerprint, the computer's name, and the live-code flag. The name comes from `scutil --get ComputerName`.
10. **Only where a phone can reach it.** A relay on this computer with no address written listens on 127.0.0.1 only, which a phone cannot reach (the QR link has the same limit today). Such a computer announces nothing.
11. **macOS only.** The daemon announces when `/usr/bin/dns-sd` exists; the devbox announces nothing and is paired by scan.

## The phone

12. **Permissions.** The phone app has asked for no permission so far, and its build refuses any. It now asks for two: the camera (scan) and the local network (finding computers), with `NSBonjourServices` = `_tend._tcp`. Android adds `CAMERA` only; the system's NSD service does the multicast, so no multicast permission is needed. The Android build keeps targetSdk at 36, because from API 37 Android blocks NsdManager unless the app asks for `ACCESS_LOCAL_NETWORK` at runtime. Raising it means asking for that permission and saying so on the screen when it is refused. Every other permission stays refused.
13. **Finding computers** goes through the existing `phone_surface` bridge as new kinds (no new command): iOS `NWBrowser`, Android `NsdManager`. The page reads the list every 500 ms while the pairing screen shows, because the Swift bridge cannot push to the page.
14. **The scanner runs in the page**: `getUserMedia` into a `<video>` inside the card, decoded by `jsqr` (a new dependency, Apache-2.0, no transitive dependencies). It is the only way the camera sits inside the card. If WebKit does not treat the app's origin as secure on a device, the fallback is the native scanner plugin.
15. **iOS shows its local network prompt when the app opens**, because the search starts then.

## The computer

16. **The confirm opens wherever you are in Tend**, not only in Settings.
17. **The notification has no buttons.** On macOS Tend's notifications carry a title and text only; a click opens Tend at the confirm. Buttons on the notification would need new native work.
18. **Settings draws the code straight from the press** and shows it while the line is still connecting, instead of asking for the whole phone state again.

## Tendy

19. **4× sheets for every colour**, from the full-size art the 1× sheets were made from. The 1× sheets used by the widgets stay.
20. **One peek image.** The app's peek becomes the site's 1056-pixel drawing, so every peek in the app gets sharper; no second peek constant.

## Not covered

- The phone builds are checked in the iOS simulator and Android emulator. The simulator has no camera, so the scanner is checked in a browser and must be tried on a device.

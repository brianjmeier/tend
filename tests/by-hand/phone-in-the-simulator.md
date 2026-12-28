# The phone app in the iOS simulator, end to end

This proves, on one Mac, that the phone app built from this tree pairs with a
daemon through a relay, reads Home, sends words to a Tendy and reads its
answer, answers an ask, and keeps reading when it is put away, ended, or cut
off from the relay. Everything in it is throwaway: a daemon under a scratch
folder, the relay program on `127.0.0.1:8787`, and a Tendy on the stand-in
program the tracer tests use. No real agent program, model or key is run.

Run every command from the root of a clean checkout, in the foreground. The
shell is zsh.

## What it needs

- Xcode with an iOS simulator runtime, and the Rust toolchain the phone build
  uses (`bun run build:phone-sim` picks it).
- `ios_webkit_debug_proxy` (Homebrew). It is how this scenario reads the page
  and presses in it: Web Inspector on the simulator's web view, through the
  socket the simulator opens on this Mac.
- The two devices `bun run phone start` makes, "Tend iPhone" and
  "Tend iPad". Touch no other device and erase none.

What it cannot do on its own: tap iOS's own "Open in 'Tend'?" prompt,
and turn the iPad on its side. Neither is part of the page, and the tools here
have no tap on the system and no rotation (`xcrun simctl` has neither, and an
XCUITest runner could not be attached on the Mac this was written on). Steps
2, 8 and 10 say what a person does at the Simulator app for those two.

## The tools

- `bun tests/by-hand/phone-in-the-simulator.ts <verb> <scratch>` sets up and
  reads the Mac's side: `up`, `pair`, `read`, `say <words>`, `relay-stop`,
  `relay-start`, `down`. Run it with no arguments for what each does.
- `bun tests/by-hand/phone-page.ts 9222 '<script>'` runs JavaScript in the
  phone app's page and prints its value. Pressing in the page is
  `element.click()`; typing into a field sets its value with the input's own
  setter and fires `input`, which is what React reads.
- `xcrun simctl io <device id> screenshot <file>` takes each screenshot. Keep
  them under `.cache/phone9/`, named by step.

## Before the steps: build the app and start the Mac's side

```sh
bun run build:phone-sim
scratch=$(mktemp -d)
bun tests/by-hand/phone-in-the-simulator.ts up "$scratch"
```

The build prints where the app is. `up` starts a daemon under the scratch
folder (never your own home), the relay, Home, a Builder on the stand-in,
turns the phone on with the relay `http://127.0.0.1:8787`, and prints the
Builder's name and a pairing link. A code is good for ten minutes: if more
time passes before step 2, run `pair` for a new link. An old code is refused
on the phone with "The Mac refused the pairing: there is no pairing code now.
On your Mac, open Settings, then Phone and relay, find your Mac's name, and make a new
pairing code."

`read` shows two Tendies: `home` (Home) and the Builder, resting, with "I
heard: keep the shelf".

## Steps

1. **A cold start with no pairing.**

   ```sh
   bun run phone start iphone
   ```

   It prints the device's id; call it `$U`. Screenshot it: "Pair this phone
   with Tend", two numbered steps, a field to paste a link, and "Pair". Nothing
   under the status bar or the island.

2. **The link opened: pairing, then Home.** Start the proxy on the
   simulator's inspector socket (one booted device, one socket):

   ```sh
   sock=$(lsof -U | grep webinspectord_sim | awk '{print $NF}' | sort -u | head -1)
   (nohup ios_webkit_debug_proxy -s "unix:$sock" -c null:9221,:9222 > "$scratch/iwdp.log" 2>&1 &)
   bun tests/by-hand/phone-page.ts 9222 'document.body.innerText.slice(0, 40)'
   ```

   The last line prints "Pair this phone with Tend".

   **By the link, as a phone would.** `bun run phone open iphone '<link>'`
   makes iOS ask "Open in 'Tend'?", whether or not the app is running.
   A person presses Open in the Simulator app. A link never pairs by itself:
   the app shows "A pairing link arrived" with the Mac's pairing code and the
   relay's host to compare with the Mac, and pairs only on a press of "Pair
   with this Mac". Press it in the page, after Open:

   ```sh
   bun tests/by-hand/phone-page.ts 9222 "[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Pair with this Mac').click()"
   ```

   Each step is said with the relay's host ("Reaching the relay at
   127.0.0.1:8787.", "Opening a sealed line to the Mac through
   127.0.0.1:8787.", "Pairing with the Mac through 127.0.0.1:8787."), then
   Home.

   **Where nobody can press Open**, paste the link into the page's own field
   and press "Pair". The link is offered the same way, and pairs on "Pair with
   this Mac":

   ```sh
   link=$(bun tests/by-hand/phone-in-the-simulator.ts pair "$scratch" | head -1)
   bun tests/by-hand/phone-page.ts 9222 "(() => { const field = document.querySelector('input, textarea'); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, '$link'); field.dispatchEvent(new Event('input', {bubbles: true})); [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Pair').click() })()"
   bun tests/by-hand/phone-page.ts 9222 "[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Pair with this Mac').click()"
   ```

   To see each step said, run this before pressing, and read `window.__seen`
   after:

   ```sh
   bun tests/by-hand/phone-page.ts 9222 "(() => { window.__seen = []; new MutationObserver(() => { const t = document.body.innerText; if (window.__seen.at(-1) !== t) window.__seen.push(t) }).observe(document.body, {subtree: true, childList: true, characterData: true}) })()"
   ```

   Screenshot Home. `read` lists one phone, "iPhone".

3. **Home read.** Home shows `home · 1 Tendy`, "Gardens 1" with the Builder
   and its last words, and "Needs you 0". Compare with `read`: the same two
   Tendies.

4. **Words to a Tendy, and its answer.** Open the Builder, type, send:

   ```sh
   bun tests/by-hand/phone-page.ts 9222 "(() => { const row = [...document.querySelectorAll('div')].filter((d) => d.innerText?.trim().startsWith('<the Builder>')).sort((a, b) => a.innerText.length - b.innerText.length)[0]; row.click() })()"
   bun tests/by-hand/phone-page.ts 9222 "(() => { const field = document.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Hello from the phone — is the shelf ready?'); field.dispatchEvent(new Event('input', {bubbles: true})); document.querySelector('button[aria-label=Send]').click() })()"
   ```

   The phone shows the words and, a moment later, "I heard: Hello from the
   phone — is the shelf ready?". `read` shows the person's row with the words
   exactly as typed, and the stand-in's answer.

5. **An ask, answered on the phone.** Send `ask through Tend "Ship the shelf
tonight?"` the same way. The stand-in raises an ask through Tend; the phone
   shows it in place under the conversation, with "A · Yes" and "B · No", each
   a finger's height. `read` lists it under asks. Press Yes (the lower of the
   two "A · Yes" in the page is the one in place):

   ```sh
   bun tests/by-hand/phone-page.ts 9222 "[...document.querySelectorAll('button')].filter((b) => b.innerText.trim() === 'A · Yes').sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y)[0].click()"
   ```

   The phone shows "Message from Tend" and "I heard the answer: Yes.". `read`
   shows no open ask and the answer mail "1. Ship the shelf tonight? → Yes".

6. **Put away and brought back; ended and started again.**

   ```sh
   xcrun simctl launch $U com.apple.mobilesafari
   bun tests/by-hand/phone-in-the-simulator.ts say "$scratch" "Said on the Mac while the phone was away"
   xcrun simctl launch $U dev.tend.window
   ```

   The conversation holds the new words, with no pairing screen in between.
   Then `xcrun simctl terminate $U dev.tend.window` and `xcrun simctl launch
$U dev.tend.window`: the app opens on the list, the Builder marked, still
   paired. `read` still lists one phone.

7. **The relay stopped, and started again.**

   ```sh
   bun tests/by-hand/phone-in-the-simulator.ts relay-stop "$scratch"
   ```

   The top bar says "Not connected as of" a time, and in a conversation the
   line under the Tendy's name says it in place of its state; the garden
   still shows what it had. Pressing it opens a sheet, clear of the home bar:
   "Cannot reach your computer", "Check this phone has Wi-Fi or mobile data.
   If it does, the connection to your computer may be down for a moment.",
   "Trying again in" some seconds, "Messages you write now wait here and go
   once the connection is back." and "Try now". Then `relay-start`, and press nothing:
   within the next dial (at most 30 seconds) the word goes, and words sent
   with `say` read on.

8. **A second link while paired.** Make one with `pair` and open it with
   `bun run phone open iphone '<link>'`; a person presses Open. A sheet
   offers "Pair with this instead", and the kept pairing stays until it is
   pressed: `read` lists no new phone. This needs the tap on Open: the app
   takes a link only from its shell, and the page's own call to the shell
   cannot be stood in for from the inspector.

9. **Forget this pairing.**

   ```sh
   bun tests/by-hand/phone-page.ts 9222 "document.querySelector('button[aria-label=Settings]').click()"
   bun tests/by-hand/phone-page.ts 9222 "[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Forget this pairing').click()"
   ```

   Settings shows "This phone": the name it paired under, the relay, and
   "Forget this pairing". The press asks the Mac to remove the phone, saying
   "Asking the Mac to remove this phone from its list." for at most five
   seconds. Then the app is on the pairing screen, stays there after an end
   and a start, and `read` lists the phone no more. With the Mac's daemon
   stopped first, it forgets all the same and says "This phone forgot its
   pairing. The Mac did not confirm, so it may still list this phone: revoke
   it there if it does."

   A phone whose Mac is gone can forget its pairing too. With the Mac's
   daemon stopped before the app starts, the app opens on what the line
   says ("Your computer is not answering", or "Cannot reach your computer")
   with "Try now" and, beside it, "Forget this pairing". That press forgets
   the same way, and ends on the pairing screen with the same words.

10. **The iPad.** Shut the iPhone down (`xcrun simctl shutdown $U`), then
    `bun run phone start ipad`, start the proxy again on the iPad's socket
    (the socket changes with the device), and pair it as in step 2. Upright
    (820 wide) it is one pane: the list, then a Tendy's page with a back. On
    its side (1180 wide) the list stands beside the conversation; turning it
    is Device → Rotate in the Simulator app, by a person.

11. **Light and dark.** `xcrun simctl ui <device id> appearance dark`, then
    screenshot the pairing screen, Home and a Tendy's page; set it back to
    `light` after.

On every screenshot look for: anything under the status bar, the island or
the home bar; text cut off or running off the screen; a press smaller than a
finger; a refusal shown in the daemon's words; a press that leads to "This is
done on the Mac." (it should not be drawn at all).

## Stopping everything

```sh
pkill -f "ios_webkit_debug_proxy -s"
xcrun simctl terminate <device id> dev.tend.window
xcrun simctl shutdown <device id>
bun tests/by-hand/phone-in-the-simulator.ts down "$scratch"
rm -r "$scratch"
lsof -nP -iTCP:8787 -sTCP:LISTEN
```

The last line prints nothing. Shut the devices down; do not delete them.

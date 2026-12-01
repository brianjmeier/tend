ID: AFTER-11
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: Brian's word
Spec: [After the first install](../spec.md)

# The phone's pairing words send the person to a place Settings no longer has

**Why**: The phone's pairing screen and its refusals say "On your Mac, open Settings, then This machine, then The phone". Since the Settings rebuild the place is Settings › Phone, with a block per machine.

**What**: The phone names the place as Settings draws it now, in every sentence that names it.

**How it is proved**: A search of the phone's words for "This machine" finds none; a shot of the pairing screen.

**Ref**: `tmp/frame-shots/install-0110-phone-home.png`; `apps/phone`, `tests/by-hand/phone-in-the-simulator.md`.

## Comments
- 2026-11-28 (night-phone): every phone sentence now says "On your Mac, open Settings, then Phone, then that Mac's block"; no "This machine" is left in the phone's pairing words.
- 2026-11-28 (night-phone review fixes): the sentence now says "On your Mac, open Settings, then Phone, find your Mac's name", since Settings › Phone heads each machine's part with its name and draws no block.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

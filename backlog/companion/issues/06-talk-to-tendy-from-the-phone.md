ID: COMP-6
Status: done
Landed: d15d1478f1
Type: feature
Created: 2026-12-23
Project: companion

# Talk to Tendy from an Android phone, with what is on its screen, and let Home ask the phone for small things

**Why**: The phone is where the person is when they are away from the Mac.
They want to say something to it, have agents start on the Mac, and have Home
know what they are looking at and act on the phone around it.

**What**:

- **Talk.** A widget opens a small card that listens for one sentence and
  shows it as it is heard. The words go to the pinned Tendy, or Home, as the
  person's own.
- **Assistant.** From Android 13 Tend can be the phone's digital assistant.
  Its gesture opens the same card over any app. The text of that screen goes
  to Home, marked as the screen's and named as the phone's, only when the
  person presses Include on the card, each time. It is left out otherwise.
- **Errands.** Home's `phone.do` asks the phone to open a link or an app,
  start a message, or set an alarm or a timer. The phone shows all of it and
  does it only when the person presses.

**Decided**:

- No control of other apps. That needs the Accessibility API, which Play
  forbids for this, or Shizuku. It would be a separate build.
- Words older than five minutes are not sent without a press, so nothing said
  in the morning starts an agent at night.
- The screen is text only, as on the Mac (COMP-1, point 11). No picture.
- A press is always asked for, because what Home asks may come from something
  it read on a screen.
- Speech recognition stays on the phone where it can. Where it cannot, the
  phone's own voice input is used and the card says so.

**Left, on a phone** (none of this has run on a device or an emulator):

- The card: permission asked and refused, on-device and fallback recognition,
  Cancel, a tap outside, a second widget tap while it is open.
- The assistant: choosing it, the gesture over Chrome, a native app and an app
  that blocks screenshots, a password field, and that it is still chosen after
  a restart.
- Dictation in other apps still works while Tend is the assistant.
- Each errand, and one with no app for it.
- Two languages: the card listens in the phone's first language only.

**To decide**: whether the phone speaks Home's reply. COMP-1 rules spoken
replies out for the Mac.

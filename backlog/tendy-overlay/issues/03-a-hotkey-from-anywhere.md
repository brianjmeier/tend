# OVR-03 — A hotkey from anywhere opens Home's Tendy

ID: OVR-03
Status: in-review
Type: task
Created: 2026-11-26
Blocked by: OVR-02
Spec: [Home's Tendy over your other windows](../spec.md)

## Problem

Reaching for the mouse to press the overlay breaks what you were doing.

## Outcome

One key combination, from any app, opens the tray with the keyboard in its field; the same keys or Escape put it away and give the keyboard back to the app you were in. The combination is changed in Settings, Keyboard.

## Acceptance criteria

- [ ] The hotkey opens and closes the tray from another app.
- [ ] After it closes, typing goes to the app you were in.
- [ ] When another app already holds the combination, Settings says so in plain words and offers to pick another.
- [x] The combination is kept across a restart.

## Comments

2026-11-26 — Opened from Brian's request of the same day.

2026-11-27 — Built on `brian/overlay`. The combination is kept by the daemon (`overlay.keys`) and handed to the shell at start (tested). Left for a person: the hotkey opening and closing the tray from another app, and typing going back to that app after it closes (both seen in the spike, not watched in the real build). The line about another app already holding the combination is changed: macOS accepts a second holder without error (spike answer 3), so Settings says only what is true, that the keys are set and that if nothing happens another app may hold them, beside a press to change them.

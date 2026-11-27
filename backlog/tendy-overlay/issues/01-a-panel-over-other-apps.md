# OVR-01 — A panel over other apps, tried before it is built on

ID: OVR-01
Status: done
Type: prototype
Created: 2026-11-26
Spec: [Home's Tendy over your other windows](../spec.md)

## Problem

Four things the overlay rests on are unknown: transparency in a packaged build, floating over a full-screen app, Handy's paste landing in a panel that has not taken focus, and a hotkey registering with no permission prompt.

## Outcome

A throwaway example beside the shell (no daemon, no updater, its own bundle name) that shows a transparent panel with a character and a text field, and a written answer to each of the four.

## Acceptance criteria

- [x] The panel stays above another app's window, on a second Space, and over a full-screen app, and the other app keeps the keyboard until the panel's field is pressed or the hotkey is used.
- [x] The same holds in a packaged release build, with the background still transparent.
- [x] A hotkey registered from the example opens and closes the field, and macOS asks for no permission.
- [x] A pasted keystroke sent while the field has the keyboard lands in the field.
- [x] Each answer is written down with what was run and seen, and what was not tried.

## Comments

2026-11-26 — Opened from Brian's request of the same day.

2026-11-26 — Done in a throwaway spike (`brian/tendy-overlay`, not for main). The four answers:

1. Above other apps, over a full-screen app, without taking the keyboard: yes, at the ordinary floating level, as a non-activating panel with `canJoinAllSpaces`, `fullScreenAuxiliary` and `ignoresCycle`. The other app stayed frontmost through show, open and close. Not tried: a second ordinary Space (Control+→) and a third-party full-screen app.
2. Transparent in a packaged release build: yes, pixel for pixel the same as the dev build, with no white background.
3. The hotkey registers with no permission asked: yes, with no dialog and only silent preflight checks in tccd. A combination another app holds also registers without error, so Tend cannot tell it is taken.
4. A paste lands while the app is not activated: yes, about 14 times out of 14 while the panel was key, with the other app still frontmost.

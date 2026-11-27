# OVR-01 — A panel over other apps, tried before it is built on

ID: OVR-01
Status: ready-for-agent
Type: prototype
Created: 2026-11-26
Spec: [Home's Tendy over your other windows](../spec.md)

## Problem

Four things the overlay rests on are unknown: transparency in a packaged build, floating over a full-screen app, Handy's paste landing in a panel that has not taken focus, and a hotkey registering with no permission prompt.

## Outcome

A throwaway example beside the shell (no daemon, no updater, its own bundle name) that shows a transparent panel with a character and a text field, and a written answer to each of the four.

## Acceptance criteria

- [ ] The panel stays above another app's window, on a second Space, and over a full-screen app, and the other app keeps the keyboard until the panel's field is pressed or the hotkey is used.
- [ ] The same holds in a packaged release build, with the background still transparent.
- [ ] A hotkey registered from the example opens and closes the field, and macOS asks for no permission.
- [ ] A pasted keystroke sent while the field has the keyboard lands in the field.
- [ ] Each answer is written down with what was run and seen, and what was not tried.

## Comments

2026-11-26 — Opened from Brian's request of the same day.

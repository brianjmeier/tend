# OVR-02 — Home's Tendy stands in its own window above other apps

ID: OVR-02
Status: in-review
Type: task
Created: 2026-11-26
Blocked by: OVR-01
Spec: [Home's Tendy over your other windows](../spec.md)

## Problem

Home's Tendy and its tray live inside Tend's window, so you must bring Tend forward to see how Home is or to tell it something.

## Outcome

On the Mac, Home's Tendy stands in a small panel above other apps, shows Home's pose, and opens Home's conversation and a field in a tray. It can be dragged, remembers where it was put, and can be turned off in Settings. The phone is unchanged.

## Acceptance criteria

- [x] The overlay shows the pose the app's own Home Tendy shows, and changes with it.
- [ ] Pressing it opens Home's conversation; what you send reaches Home and its answer shows.
- [ ] The app you were in keeps the keyboard until you press the overlay.
- [ ] Where you dragged it is kept across a restart.
- [x] Turned off in Settings, no overlay window exists.
- [x] The overlay sends no system alert and runs no update check of its own.
- [x] The seal bed and the shell's tests pass; AGENTS.md and the gardens README say what the shell may now hold.

## Comments

2026-11-26 — Opened from Brian's request of the same day.

2026-11-27 — Built on `brian/overlay`. Ticked lines are proved by tests: the pose is one rule shared with the corner Tendy (`restingPose`, `fill.test.ts`, `overlay-app.test.tsx`); turning it off leaves no window (the seal bed's overlay run counts 0, and a fresh scratch start showed only the main window); the overlay's capability holds no notify or update command and its page makes no alerts or updates port. Left for a person at the installed app, because the screen was locked during the scratch run: the tray opening natively and Home's answer showing in it (the send reaching `tendies.say` is tested), the other app keeping the keyboard until the press (the spike saw this; the real build was not watched), and a drag kept across a restart (the seat file and its fallback are tested; the drag itself is not).

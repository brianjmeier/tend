# Home's Tendy over your other windows

Written 26 November 2026.

## Why

Brian, 26 November: "moving Home's Tendy as a overlay that can follow up to
other windows in your OS (like Codex desktop) and even react a hotkey and use
a local transcript model or handy integration (whatever is easiest) to
integrate local dictation so you can tell home to do something for you."

Today you tell Home something by bringing Tend's window forward. The work
you want to hand over usually comes to mind while you are in another app.

## What

- Home's Tendy stands in a small window of its own that stays above other
  apps' windows, on every Space, and does not take the keyboard from the app
  you are in until you ask.
- It shows how Home is (quiet, working, has something for you) with the
  poses the app already draws.
- Pressing it, or a hotkey from anywhere, opens a small tray under it: Home's
  conversation and a field to tell Home something. Pressing the hotkey again,
  or Escape, puts it away and gives the keyboard back.
- You can speak instead of type. Dictation runs on this machine.
- You can drag it elsewhere and it stays there. You can turn it off.

## What exists (main at 0bfa8408c8)

- The sprite, its poses, and which Tendy is Home (`apps/app/src/face/sprite.tsx`,
  `faceOf` and `homeOf` in `packages/view/src/index.ts`).
- On Home's board the corner Tendy already opens Home's whole conversation in
  a tray (`apps/app/src/board/board.tsx`). The overlay shows the same thing.
- Telling Home is one call, `tendies.say`.
- A second window can reach the daemon on its own; the extra board windows
  already do.
- Nothing native: no window above other apps, no transparency, no hotkey, no
  microphone or speech code.

## How, and why this way

| Piece | Route | Instead of | Why |
|---|---|---|---|
| The window | A second Tauri window turned into a panel with `tauri-nspanel`, pinned to one commit | A plain always-on-top window; about 150 lines of our own unsafe AppKit code | A plain window takes the keyboard when clicked and stays off other Spaces and full-screen apps. Handy uses the same plugin. |
| The hotkey | `tauri-plugin-global-shortcut`, default Control+Option+Space, changed in Settings | A modifier-only key such as Fn | A modifier-only key needs macOS's Input Monitoring permission. Option+Space is Handy's. |
| Dictation | Handy, which is already installed: it types into whatever field has the keyboard, so the tray's field needs nothing. A press in the tray may also start and stop it through Handy's own command-line switch. | A speech model inside Tend; Apple's on-device speech | Tend then needs no microphone permission. Tend is signed without a stable identity, and macOS forgets such grants on every install. Handy keeps its own grant. |

## Rulings this changes

- `AGENTS.md` limits the native shell to the window, notifications, updates
  and the daemon bridge. The shell gains a second window and a hotkey.
- 11 November, "no UI outside a garden's board" (`backlog/gardens/README.md`).
  The overlay is Home's Tendy and Home's own conversation, shown outside the
  window; it draws nothing a board does not already hold.
- 18 November, voice input left out of the composer
  (`backlog/gardens/composer-proposal.md`). Dictation comes in through Handy.

## Not known until tried

- Whether the transparent window stays transparent in a packaged build (an
  open Tauri bug turns some white).
- Whether it floats over a full-screen app at the ordinary floating level.
- Whether Handy's paste lands in a panel that has not taken the app's focus.
- Whether the hotkey registers with no macOS permission prompt.

OVR-01 answers these before anything is built on them.

## Brian's to decide

- The hotkey (default proposed: Control+Option+Space).
- Whether the overlay is on from the first run or turned on in Settings.
- What it shows at rest beyond the pose (for example how many things wait on
  you).
- Whether closing Tend's window leaves the overlay and the app running.

## Later

A spoken conversation both ways is its own entry: [voice mode](../voice-mode/spec.md).

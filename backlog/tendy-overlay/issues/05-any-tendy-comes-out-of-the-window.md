# OVR-05 — Any Tendy can be brought out of the window, as many as he wants

ID: OVR-05
Status: needs-info
Type: feature
Created: 2026-11-28
Blocked by: FRAME-28
Spec: [Home's Tendy over your other windows](../spec.md)

## Problem

Only Home's Tendy can stand above other apps, and only after a switch
in Settings. Brian, 28 Nov: "you should be able to turn it one by
rightcliking on a Tendy, menu with options, this option. And you should
be able to have as many Tendies out as you want". And: "when we do this
Tendy has the composer and chat, this will make a lot of sense...it
could even bring its garden out...maybe...not sure".

## What

- A Tendy has a menu, opened by a right-click on it, and one of its
  options brings that Tendy out: it then stands in its own small window
  above other apps. The same option puts it back.
- Any number of Tendies can be out at once, each in its own window,
  each where he left it.
- A Tendy that is out is the same Tendy as in its garden's corner
  (FRAME-28): its bubble is its conversation, with the one composer and
  its row of glyphs, at the sizes he sets. The overlay stops drawing a
  tray of its own.
- Built after the bubble (FRAME-28), because that is what comes out.

## The lead's leans, not ruled

- The menu is the one a Tendy already has (⋯: Details, Rename, Start
  over, Archive) with the new option in it, so a right-click and ⋯ open
  the same list from one source. Nothing lives only behind a
  right-click: ⋯ and the keyboard reach it too, and a Tendy can bring
  itself or another out with a tool, as with every act the UI has.
- "A Tendy" is wherever one is drawn: the Tendy in a garden's corner,
  its card on a board, its row in the sidebar.
- The switch in Settings goes: the menu is the way to turn it on.
  Settings keeps the hotkey.
- Which Tendies are out, and where each window is, is kept per device,
  the place as a share of the screen it is on, so another screen or
  resolution does not lose it.

## To ask him

1. "it could even bring its garden out...maybe...not sure": a Tendy out
   with only its bubble, or with its garden's canvas too? Not built
   until he says.
2. Which Tendy the hotkey opens once several can be out: Home's, the
   one used last, or all of them.
3. What the right-click menu holds besides this option: the same as ⋯
   (the lean), or more.
4. What closing Tend's window does to Tendies that are out.
5. The four choices of 27 Nov he never confirmed (OV1 to OV11): off
   until turned on, Control+Option+Space, only the pose at rest,
   closing the window unchanged. The first is replaced by this ticket.

## How it is proved

A page test: the option is in a Tendy's menu, by right-click, by ⋯ and
by key, and acts. On the WebKit bed: two Tendies out are two windows,
each with its own bubble; after a restart both are back where they
were. A look by computer use over another app.

## Ref

OVR-02, OVR-03; FRAME-28 (the bubble); `native/shell` (the panel
window), `apps/app/src/shell/own-window.ts`; the bed's `overlay`
window, which is 112 by 120 at rest and measures no kit row.

## Comments
2026-11-28: filed from his two messages in the night's session
(FD-R142). A direction, with five points still to ask.

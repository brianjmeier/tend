# UPK-504 — Upkeep sees the window as the person does, and takes notes drawn over it

ID: UPK-504
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-29
Project: upkeep
Blocked by: UPK-496 (Upkeep set up in Gardens)

## Why

Brian, 29 November 2026, after he took a screenshot of Tend, drew a red box round the garden's head and wrote "There's a padding issue here, this is too close to the top bar" beside it (`~/Desktop/Screenshot 2026-11-29 at 9.02.46 PM.png`): "I want to have that a feature built in into upkeep. Upkeep should be able to see the ui just like I do and trigger a mode where I can annotate and comment over elements of the webview. This then gets screenshoted and commented on the board just like I did. We should build that feature generically, so we can extend it (later) to any browser not just tend's tauri's webview."

Today he leaves Tend to do it: a system screenshot, a drawing tool, and a file nobody in Tend can see.

## What

1. **Upkeep sees the window.** Upkeep's Tendy can take a picture of the Tend window as the person sees it, on request and when a note is made.
2. **A mode to mark it.** A press (and a key) starts a mode over the window in which the person boxes or points at elements and writes a note beside each, as he did by hand. Leaving the mode without a note changes nothing.
3. **It lands on the board.** The marked picture and its notes become a card on Upkeep's board, each note a comment at its spot, so the Tendy reads them like any comment and can answer, resolve or turn them into a ticket.
4. **Built generically.** The part that marks a page and returns a picture with notes and the elements under them does not know it is in Tend's own web view: it is one interface with Tend's window as its first adapter, so a browser page can be the second later. No second adapter is built now.

## Open before it is built (his to answer)

- Whether the mode is Upkeep's alone or any garden's Tendy can be handed a marked picture.
- Whether a note names the element under it (its part and words) beside the picture, so the Tendy need not read it from pixels.

## How it is proved

A test at the marking part with a fake page; one real run in the installed window: a box and a note drawn, the card on Upkeep's board with the note at its spot, read by the Tendy.

## Ref

A comment at a spot on a card (FRAME-27) is the board half that exists. The Tendy overlay over other apps (the overlay lane) is the nearest thing to a mode over a window.

## Comments
2026-11-29: filed from his words. To build later, on Upkeep's backlog.

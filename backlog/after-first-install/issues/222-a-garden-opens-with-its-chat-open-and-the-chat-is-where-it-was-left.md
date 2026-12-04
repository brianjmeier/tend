ID: AFTER-222
Status: done
Landed: 7b1afb40b9
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A garden opens with its chat open, and the chat is where it was left

**Why**

The owner, 2 Dec: "when openning a new garden the chat should be opened
by default. Then the chat position on the scroll should be saved when I
leave or close a garden and when nothing is saved, it should default to
scrolled all the way to the end, not the top".

**What**

A garden with nothing kept for its bubble shows the chat open; one the
person closed stays closed. The chat's scroll position is kept per Tendy
when the person leaves or closes the garden and is there on return.
Nothing kept means the end.

**How**

Brief: `~/dev/tend-worktrees/chat-open-BUILD.md`. The lead's lean, not
his words: where an open chat would cover the whole board (the phone), a
new garden still opens on the board.

**How it is proved**

A failing test before each of the three, through the window's ports;
pictures at 1440 and 390.
- 2 Dec, about 13:45 (FD-R438): landed on main through 7b1afb40b9 on twelve green steps and the seal step green alone on the same head (its layout part ran out the watchdog inside the suite, AFTER-224). Home follows the one rule; the phone stays closed. A chat opening at the top was not reproduced and is looked for after the install.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 7b1afb40b9.

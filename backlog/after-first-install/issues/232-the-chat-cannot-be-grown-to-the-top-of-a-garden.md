ID: AFTER-232
Status: done
Landed: c078aee5d9
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The chat cannot be grown to the top of a garden

**Why**

The owner, 2 Dec, on Home in the installed app: "also I can't expand
the chat to the top", and "I tihnk the bug was caused by the layout
changes Home made". Home's Tendy had just put a region above the
gardens.

**What**

At its tallest the chat reaches the head strip on every board,
whatever a Tendy has put on it. Dragging its top edge grows it and
selects nothing on the page behind. A size he kept comes out right
without a touch.

**How**

The chat's layer started under Home's Cards and Rows row, which
anything above the gardens pushes down, and its place was read again
only on a resize. That row now counts only while it stands within
24 px of the head strip; the layer also watches the board that holds
both; a grip's pointer down is prevented.

**How it is proved**

Tests in the app: a note above Home's gardens leaves the chat under
the strip alone; a note put there while Home is open moves it; a
grip's press is prevented. Pictures at 1372 x 860 before and after.

- 2 Dec, 15:05 (FD-R448): fixed on `brian/chat-grow`, three commits,
  not landed: landing waits on the owner (FD-R445). Limits: 24 px is
  a measure, not a rule of the board's structure; with asks above the
  gardens the tallest chat covers the Cards and Rows presses. Not
  checked: selection in the app's own engine, the installed app, the
  phone.
- 2 Dec, 16:00 (FD-R452): landed on main through c078aee5d9, joined with three other lanes on one green landing suite; pushed by the owner. His recording of the chat as a sliver on Home is this fault at its worst; looked for in the real window after the install.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: c078aee5d9.

ID: BOARD-10
Status: backlog
Landed:
Type: bug
Created: 2026-12-27
Project: boards

# A short drawing leaves room to write a comment

**Why**: A comment's editor stays inside the drawing it is on. On a drawing
41 px high that leaves 25 px to write in, and the rest is reached only by
scrolling.

**What**:

- The editor keeps a height one can write in, also where the drawing is
  shorter than that.
- Nothing of the comment or its controls is cut off.

**How to verify**:

- On a drawing 41 px high, a comment of several lines shows the line being
  written, and its controls can be reached.
- On a tall drawing nothing changes.

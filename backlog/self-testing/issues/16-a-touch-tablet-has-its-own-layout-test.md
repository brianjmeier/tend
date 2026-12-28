ID: QA-16
Status: backlog
Landed:
Type: task
Created: 2026-12-27
Project: self-testing

# A touch tablet has its own layout test

**Why**: The window's layout tests draw a wide window and a phone of 380 by 820. A phone now shows a board as one column, so no test draws the canvas a
touch tablet shows.

**What**:

- One more scene has a tablet's size and touch, beside the other two.

**How to verify**:

- The scene shows the canvas, not the column. It fits its pane, and its
  controls can be reached.

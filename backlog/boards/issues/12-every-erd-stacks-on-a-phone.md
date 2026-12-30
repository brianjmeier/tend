ID: BOARD-12
Status: backlog
Landed:
Type: feature
Created: 2026-12-30
Project: boards

# Every ERD stacks on a phone

**Why**: A migration in a narrow room stacks its tables at full size, with its
relations down the side. An ERD drawn with `Diagram` in the same room shrinks
until its columns cannot be read.

**What**:

- One place chooses how an ERD is laid out, for `Diagram` and `Migration`
  alike, and measures the room once.
- A drawing that holds a Group, a Look or a Tendy keeps its map, as the
  stacked layout does not draw them.

**How to verify**:

- Draw the same tables as a `Diagram` and as a `Migration` at 360 pixels, and
  read each column in both without zooming.
- An ERD with a Group still shows it.

ID: COMP-2
Status: backlog
Type: feature
Created: 2026-12-22
Project: companion

# Home draws on the screen to show what it means

**Why**: Home can see the screen and answer beside its Tendy (COMP-1), but it
can only say where something is. OpenAI Skydive circles and points at what it
is talking about. COMP-1 left this out from the start as a later ticket, and
it was split out on 22 December.

**What**: Home can put a mark, such as a circle or an arrow, over a place on
the person's screen, in the overlay it already has.

**To decide**:

- Which marks there are, how long one stays, and what clears it: time, a
  press, or the window under it moving.
- How Home names a place. `overlay.look` gives it a picture, but nothing yet
  ties a point in that picture to a point on the screen after it scrolls.
- Whether a mark may cover an excluded app or a full-screen one.

**Done when**: not written until the points above are ruled.

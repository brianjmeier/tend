ID: AFTER-56
Status: ready-for-agent
Type: task
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A card in the garden's own canvas is headed by a name, not by the page's id

**Why**: A page drawn into the garden's own canvas is headed by the id the Tendy gave it ("sketch", lower case), while a card in a named region is headed by the region's title.

**What**: A page's head reads a name a person would write: the page's own title when it has one (a words page's title, a markdown page's first heading), else the id turned into words the way the app already does for other ids. One place decides it.

**How it is proved**: A test draws a page with a title, one with a heading and one with neither, and reads each head.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK-REPORT.md`, finding 12, shot `11`.

## Comments
2026-11-29: filed from the first look by eye at the canvas line on a scratch daemon.

ID: AFTER-56
Status: done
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
2026-11-29: built on brian/night-reads: one place, useDrawingNamer in apps/app/src/descriptions/drawing-name.ts, names a drawing: the region's title, else the page's own title (an html page's <title>, a markdown page's first heading), else the page id in words as roleNameOf turns ids; the card's head, its Comment press, its frame's title, the turn's card and the arrows ask it.
2026-11-29: review fixes on brian/night-reads: a markdown page's first heading that heads its card is not drawn again in the body, and reads as plain words; a view on the canvas is headed by its region in words; the person's draft row and the transcript's places name a page through the same namer, while the sentence sent to the Tendy keeps the page's id.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

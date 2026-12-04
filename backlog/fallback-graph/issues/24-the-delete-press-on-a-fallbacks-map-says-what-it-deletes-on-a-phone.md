ID: FG-24
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-30
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# The delete press on a fallbacks map says what it deletes on a phone

**Why**: Found by the look by eye of the sign-in join, 30 Nov, and there before it: at 380 px the trash press of a map on Settings, Fallbacks drops to its own line and stands there as a glyph alone, with no word beside it and nothing near it saying which map it deletes.

**What**: At every width the press stands on its map's own head line, carries its glyph and its word, and is at least 40 px on touch.

**How it is proved**: The kit's Fallbacks sample measured headless at 380 px, light and dark: the press shares the head line's box, has a word, and is 40 px or more each way.

**Ref**: FD-R278; `sign-in-JOIN-REPORT.md` line 128.

## Comments

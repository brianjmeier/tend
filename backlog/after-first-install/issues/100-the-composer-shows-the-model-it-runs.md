ID: AFTER-100
Status: done
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The composer shows the model it runs, and its focused frame is soft

**Why**: 30 Nov, on 0.1.22: "the curent model should be visible on the composer". The composer shows only the program's mark and a chevron; the model is in a tip. A Tendy pinned to one model, or moved to another by its fallbacks, looks the same as any other until the picker is opened. And of the composer with the caret in it, with a screenshot: "that sharp think border on the input looks bad" (a two-pixel accent outline on a square box).

**What**: The press that opens the picker reads the program's mark, the model's short name and, when one is set, the effort; the route it shows is the one the next message runs on, so a move by a fallback changes it. The composer's box has the field's rounded corners and, with the caret in it, a one-pixel line in the accent colour that follows them; focus stays visible by keyboard.

**How it is proved**: Tests of the press's words for a chosen route, a route with no model of its own, and one still being read. In a browser, light and dark, wide and phone: the composer at rest, focused, and after a move.

**Ref**: FD-R227.

## Comments
- 2026-11-30: the route press draws the short model and, muted, the effort (the program's own choice with no model, Reading… while read, nothing when unread or with no route); the model cuts with an ellipsis at max-w-36 and the effort steps aside in a row under 288px; BOX_FOCUS_RING is now the box's own line turning accent, and the composer's box is rounded-press with a line-strong line all round. Builder fb-composer.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.

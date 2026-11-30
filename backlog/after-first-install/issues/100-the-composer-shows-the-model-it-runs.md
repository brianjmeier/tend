ID: AFTER-100
Status: todo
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

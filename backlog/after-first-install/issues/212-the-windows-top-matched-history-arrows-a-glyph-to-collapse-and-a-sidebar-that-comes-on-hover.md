ID: AFTER-212
Status: todo
Type: improvement
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The window's top: matched history arrows, a glyph to collapse, and a sidebar that comes on hover

**Why**

The owner, 2 Dec, on the installed window: "We need to fix the history
arrows in the breadcrumbs. We should remove the "hide" text and keep
only the icon to collapse. On the collapsed sidebar the animation is
really awkard because the whole canvas moves down because some elements
are now above it. The [] Gardens should be removed and the sidebar
should appear on hover to the leftside isntead, with an overlay. Jump
should be removed completely from there, they users will just use the
keybind." And: "clicking the "topbar" (now does not exist really) so
where breadcumbs and tabs live, should drag the window and double
clicking should expand it".

**What**

- Back and forward are a matched pair of presses before the crumbs;
  forward is dim and inert with nowhere to go.
- The collapse press is the sidebar glyph alone, with a tooltip and its
  keybind.
- Collapsed, no band stands above the canvas: the canvas keeps its top
  edge and only grows to the left. The "Gardens" press and the short
  Jump field are gone; Jump is its keybind.
- With the sidebar collapsed, the pointer at the window's left edge
  brings the sidebar in over the canvas; it pushes nothing and leaves
  when the pointer leaves. The glyph inside it pins it open.
- The row that holds the crumbs and tabs is the window's title bar:
  dragging its empty part moves the window and a double click zooms it;
  the presses in the row still press.

**How**

The design is an interactive page the owner looks at before anything is
built (kept beside the worktrees, `frame-top-design/index.html`, with
the numbers: entry zone 8 px, in after 120 ms, out 300 ms after the
pointer leaves, slide 200 ms in and 160 ms out, crumbs start 74 px in
when collapsed). Open with him: whether Jump stays in the open sidebar
(the page keeps it), whether the wordmark stays when collapsed (the
page drops it), and whether anything but the edge and the keybind
brings the sidebar back.

**How it is proved**

Pictures at 1440 light and dark, open, collapsed and hovered, measured:
the crumb row's top is the same in all three; no press under 28 px; in
the real window, a drag on the row moves it and a double click zooms it.

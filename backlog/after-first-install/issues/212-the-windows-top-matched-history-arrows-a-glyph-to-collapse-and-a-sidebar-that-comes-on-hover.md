ID: AFTER-212
Status: done
Landed: a4a039d547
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

- 2 Dec, 08:24: the owner, on the design page with the sidebar hovered
  in: "on this case the rest of the canvas should have an overlap
  focusin on the sidebar. Like this", with a picture of another app
  whose sidebar comes in over a dimmed window. Ruled: while the sidebar
  is in, the rest of the window dims. The page's choice between a
  shadow and a dim is gone.
- 2 Dec, 08:30: he answered the page's three questions. Nothing but
  the edge and the keybind brings the sidebar back: "agreed". The entry
  zone: "keep 8". The wordmark when collapsed: "agreed crumbs step
  asaide and (something that's not on the design) stop lights should be
  alinged with the breadcrumbs, always so they look centered when the
  sidebar collapses". So: no wordmark when collapsed, the crumbs start
  after the window buttons, and the window buttons sit on the crumb
  row's centre line in both states. Jump in the open sidebar was not
  ruled and stays. Building.
- 2 Dec, 09:27: landed on main (FD-R417), 13 green steps. With one tab the crumbs sit in the top row with the window buttons; with more tabs the buttons stand on the tab row and the crumbs keep a second row (shown to him in pictures). Owed in the installed window: the drag, the double click that zooms, the real window buttons against the row's middle, and the left edge in full screen.
- 2 Dec, 11:10 (FD-R430): by his word the sidebar that comes in stands on the window's left edge at full height, rounded on its right corners only. Built on `brian/side-flush`, not on main yet; not seen in a picture.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: a4a039d547; the flush sidebar; the rest is e119bfee28.

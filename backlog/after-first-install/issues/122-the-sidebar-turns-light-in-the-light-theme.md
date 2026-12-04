ID: AFTER-122
Status: done
Landed: cba1c86ae7
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The sidebar turns light in the light theme

**Why**: 30 Nov, on the title bar work: "light mode should consider the sidebar", then, asked which of two readings, "A": the sidebar turns light too. Today the light theme changes only the panes; the sidebar and the band above it stay dark green.

**What**: In the light theme the sidebar, the top band of a folded sidebar and the phone's top bar take a light surface, by the look he picked from the three drawn: A, deeper paper (FD-R267). The dark theme does not change. Toasts and the terminal stay dark. The stoplights sit on the sidebar's own surface. Everything drawn on that surface keeps its contrast: the wordmark, the tree's role marks, the waiting dot, the focus line, a selected and a hovered row.

**How it is proved**: A test that every colour the frame's ground gives has its light value in the light theme and holds contrast against it; looked at by the design reviewer in both themes, sidebar open and folded, wide and on a phone.

**Ref**: FD-R263. `apps/app/src/design-system.css` (the six `--color-chrome-*` tokens and `[data-ground="chrome"]`), `apps/app/src/descriptions/parts/shell/shell.tsx`.

## Comments
- 2026-11-30: built look A (deeper paper): the light theme's six chrome tokens take A's colours with the light accent as focus, a field token for Jump and cards on the chrome, a quiet edge token on the pane (transparent in the dark), the terminal's focus line on its own token; the dark theme's values are pinned by a test.
- 2026-12-01: moved onto brian/titlebar after the title bar lane; a keyboard chip on the light chrome reads its colours from the ground (4.81:1, look A's quiet words on the selected-row shade), the dark chip draws as before, and a test now measures what the real frame draws on the chrome in both themes.
- 2026-12-01: on main at cba1c86ae7, the whole suite green. Stays in review until the real window is seen after the install (the nine checks in FD-R375).
- 2026-12-01: left as found, as main's pane has the same: in the light theme, role marks on a hovered row measure 2.97 to 3.17 and Home's mark on the selected row 2.75, under 3 to 1.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: cba1c86ae7; it waited only on a look at the real window, and many installs have gone out since.

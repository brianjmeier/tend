ID: AFTER-112
Status: done
Landed: cba1c86ae7
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# The title bar and stoplights sit inside the window again

**Why**: 30 Nov, using 0.1.22: "also, like before gardens, the title bar and stoplights should be better integrated into the window". Before Gardens every window opened with the title bar overlaid, the title hidden and the stoplights placed inside the page's top corner; today's shell sets none of that, so the system's title bar sits above the page.

**What**: Every desktop window Tend opens has no separate title bar; the stoplights sit over the frame's own top corner; the page leaves them room at every zoom and none in full screen; nothing pressable is ever under them; the frame's empty top strip drags the window. No bar is added to hold them. A browser and the phone are unchanged.

**How it is proved**: The shell's tests for how a window is built; the page's tests for the room it leaves, at three zooms, sidebar open and folded. A real window is looked at after the next install, not before.

**Ref**: FD-R248. Old code on `backup/main-before-gardens`: `native/tend-shell/tauri.conf.json`, `native/tend-shell/src/desktop/mod.rs`, `packages/renderer/src/shell/window-chrome.ts`.

## Comments

- 30 Nov, 10:00: he added "the sidebar has a transition". Read: the old sidebar opened and folded with a movement of its width (160 ms, easing out, none under reduced motion); nothing was found on main that moves it. In this ticket: that movement comes back, and the stoplights' room holds through it.
- 2026-11-30: built on brian/titlebar: every titled window lays its title bar over the page with the title hidden and the stoplights placed from native/shell/lights.json; the page keeps their room (sidebar head open, top band folded) at every zoom and none in full screen, drags by that strip, and a press on the sidebar glides the frame's column. A real window is looked at after the next install.
- 2026-12-01: rebased onto main with the light sidebar on the same branch (brian/titlebar); main's whole-window pages and new settings keep the top strip and the lights' room, the screen window main split out is replaced by the lane's window-screen; the lead checks the real title bar, lights and drag after the install.
- 2026-12-01: on main at cba1c86ae7, the whole suite green. Stays in review until the real window is seen after the install (the nine checks in FD-R375).
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: cba1c86ae7; it waited only on a look at the real window, and many installs have gone out since.

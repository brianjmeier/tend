ID: FRAME-30
Status: in-review
Type: feature
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# Dragging a tab does not split a pane or open a window

**Why**: Brian, 28 Nov: "dragging a tab around should also split aand open in its own window automatically. Dragging a tab to the side, splits. Dragging a tab outside, opens a new window with it." Today both need a press.

**What**: A tab can be dragged. Dropped on a pane's left or right edge it splits the pane there and opens in the new half; while it is held over an edge that half shows where it will land. Dropped outside the window it opens in its own window. Dropped on the tab row it changes the tabs' order if that exists today, else it stays where it was. Every one of these keeps its press and its key: dragging is a second way, never the only one.

**How it is proved**: Page tests for the drop on a side and on the tab row. The drop outside the window needs the installed app: a test on the WebKit bed or a look by computer use, said plainly in the report.

**Ref**: FD-R108; `apps/app/src/shell/` (tabs, panes, own windows), `native/shell` for the window; the kit's rule that nothing animates at rest.

## Comments
2026-11-28: filed from his answer to question 13. Check first what the web view gives for a drag that leaves the window; if it gives nothing, say so before building a workaround.
2026-11-28: probed macOS `WKWebView` (with `mouseDown`/`mouseDragged`/`mouseUp` outside the window bounds, with and without `setPointerCapture`) and Playwright WebKit `webkit-2336`: both report `pointermove` and `pointerup` with out-of-bounds `clientX`/`clientY` (which `apps/app/src/shell/use-pane-drag.ts` already handles via `droppedOutside`), and `wry`/`tao` do not swallow them. Added a solid vertical insertion line (`kind: "tab"`) on the tab row in `apps/app/src/shell/drag-target.ts` and `apps/app/src/shell/shell.tsx`, carried the dragged tab's own glyph on the ghost (`use-pane-drag.ts`), guarded edge drop targets with `roomFor` and outside window drops with `ownWindowFor`, and proved them in `apps/app/src/shell/panes.test.tsx`. Dropping outside in the installed Tauri app still needs a look by computer use.
2026-11-28: correction to "Today both need a press": the base (575d1bcad2) already split a pane when a tab was dropped on its side and opened a tab dropped outside the window in a window of its own (`use-pane-drag.ts`, `drag-target.ts`, `GardenShell`'s drop; proved by `panes.test.tsx`'s edge, only-tab, outside and Escape cases). This branch adds the solid line on the tab row, the tab's own glyph on what is dragged, no split offered on a pane too narrow to halve, no window asked for Settings or a terminal dropped outside, pointer capture once a drag starts (let go on Escape, a cancel or a lost hold), and drags from a mouse only. The drop outside the window is still to be confirmed on the installed app by the lead.

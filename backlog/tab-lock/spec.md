# Tab lock (preview tabs)

Status: built (uncommitted), agreed with Brian 2026-10-07
Created: 2026-10-07

## The behaviour elsewhere

The editors call this **preview mode**. VS Code (and Cursor, which inherits
it) ships it as `workbench.editor.enablePreview`; Sublime Text calls the same
tab a *preview* or *transient* file.

- A tab opened by a light gesture (single click in the file tree, a search
  result, go-to-definition) is a **preview tab**. Its title is set in
  *italics*.
- A tile (an editor group) holds **at most one** preview tab. Opening the next
  file with a light gesture **replaces the preview tab** instead of adding a
  new one. The tab is the window; its contents change.
- A preview tab becomes a **kept tab** (VS Code: "Keep Open"; Brian's word:
  *locked*) when the user:
  - double-clicks the tab, or double-clicks the item that opened it;
  - starts working in it (in VS Code: the first edit that dirties the file);
  - runs the explicit command (VS Code `⌘K Enter`, "Keep Editor").
- A kept tab is never replaced. The next light open from it lands in the
  tile's preview tab, creating one beside the active tab when none exists.
- Kept is **not pinned**. Pinning holds a tab's position at the front of the
  strip and hides its close button; keeping only stops it being replaced. A
  tab can be kept without being pinned.
- Locking is one-way: nothing turns a kept tab back into a preview tab.

## What Tend does today

`Shell.openTab(tabId, "replace")` calls `replaceActiveTab` with a fixed rule,
`keepsPlace` in `packages/renderer/src/shell/Shell.tsx`: a station page, Home,
Archive or Settings tab is always kept (the new tab is inserted beside it);
a session, desk, PRs or terminal tab is always replaced. The decision is made
by the tab's kind, not by the user, and nothing on the tab shows which of the
two it is.

`⌘`-click already opens a new tab (`"tab"`) and the beside verbs split
(`"beside"`); those stay as they are.

## Proposed behaviour in Tend

1. **Each tile has at most one preview tab.** The tile records it:
   `WorkspaceTile.preview: string | null`. Every other tab in the tile is
   kept. It persists with the layout, like `history`.
2. **A replace-open lands in the preview tab.**
   - Active tab is the preview → replaced in place (today's behaviour).
   - Active tab is kept and the tile has a preview elsewhere → that preview
     tab is replaced and activated.
   - Active tab is kept and there is no preview → a new preview tab opens
     directly to the right of the active tab.
   - The target is already open in the tile → activate it; nothing changes
     state.
3. **Opening by `⌘`-click, "New tab" (the strip's +), dragging a tab in, or
   splitting beside opens a kept tab.** Only the light gesture
   (`"replace"`) makes a preview. The empty tab a split or Home leaves is the
   pane's preview, so the first thing opened fills it.
4. **A preview tab is kept when the user:**
   - double-clicks the tab;
   - chooses **Keep open** in the tab's context menu;
   - types in a multi-line field in the tab — the session composer or a
     file editor (working in it — VS Code's "first edit"); a one-line
     search field does not count;
   - drags it to another tile or another position.
5. **The preview tab's label is italic.** No icon, legend or tooltip; the
   italic is the signifier every editor user already reads.
5a. **Every tab shows its ×**, not only the active one.
6. **`keepsPlace` is deleted.** Kind no longer decides; Home, a station page,
   Archive and Settings open as preview tabs like everything else.
7. **Back/forward is unchanged.** Walking the tile's trail revisits tabs
   through the same rule as a replace-open.
8. **Phone (one pane) is unchanged.** It already shows one tab and replaces.

## Decisions (agreed 2026-10-07)

- Double-clicking a sidebar row keeps the tab it opened.
- "Working in it" is typing in a multi-line field (composer textarea, file
  editor). Built as one rule on the tab's panel, so it covers authored views
  without Tend core knowing what a station draws. It fires on the first
  keystroke rather than on send.
- An existing preview tab is replaced where it stands; the strip never
  reorders.
- Saved layouts read with no preview: every tab already open is kept.

## Not in scope

- Pinned tabs (already a feature; untouched).
- A setting to turn preview mode off.
- An unlock verb.

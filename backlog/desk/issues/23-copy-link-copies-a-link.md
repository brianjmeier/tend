# DK-23 — Copy link in the selection bubble's `⋯` copies a link that opens the lines in Tend

ID: DK-23
Status: needs-info
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-03](03-file-surface.md) criterion 4 caveat (closing proof row #4) and [SS-01](../../session-sheets/issues/01-file-sheets.md) line 37 ("Define and demonstrate Copy link")
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

The bubble's `⋯` lists Copy link disabled, titled "Deferred: there is no link scheme to copy yet."
(`packages/kit/src/file-editor.tsx`). The iPad edit menu (DK-06) carries the same disabled item.
The only ticket that owns a working Copy link is SS-01's unchecked line 37, and SS-01 is slated to
close. A shipped dead menu item would then have no home
([closing proof](../../closing-proof-2026-09-23.md), DK-03 row #4).

## Outcome

Copy link copies a link that, opened on this machine, brings the Worker's desk forward with that
file at those lines (machine · root · path · range · provenance). Wherever no link scheme is served,
the item is absent from the menu.

## Acceptance criteria

- [ ] Brian decides the link scheme (why this is `needs-info`): a `tend://` URL the desktop app
  registers, or a plain `file:` link with a fragment. If it is a new word, it is documented in
  `docs/rebuild-plan.md`'s glossary. If he decides Copy link should go instead, the item is removed
  from the bubble and the iPad menu, and this ticket closes on that.
- [ ] Copy link puts that link on the clipboard through the shell's clipboard port. Opening the
  link lands on the owning Worker's desk with the range selected, through the same path DK-04's
  card press uses.
- [ ] Where the scheme is not served (a harness, a browser build), the item is absent, not
  disabled.
- [ ] Tests: the link's text for a saved and an unsaved selection; opening a link reaches
  `stage.openSession` with the file and range; the item is absent without the scheme.
- [ ] SS-01 line 37 is closed by reference to this ticket.

## Comments

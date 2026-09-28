# DK-14 — A restored `s:` or old-key tab also paints the pane's inactive tab under it

ID: DK-14
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: live check of DK-09 on main 615df5b3, 2026-09-23
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

DK-09 promised that pane trees saved before it still restore. They do restore, but they draw
wrong. Setup: a pane holds a Worker's tab and the `workers` page tab, and the Worker's tab is
active. Save the tree with the old spelling and reload the page:

- with `s:<sessionId>` (the session tab every tree held before DK-09), or
- with `d:workers/<sessionId>` (DK-05's desk key),

The pane then holds **two visible tabpanels, 422 px each**. The session (conversation and
composer) takes the top half, and the inactive Workers page takes the bottom half. Only one tab
is marked active in the strip. The recorded tree was `["s:sess-f3be4bfe-aacb","workers"]`,
`active=s:sess-f3be4bfe-aacb`, and the same shape for the old desk key.

The control is the same reload with the current key `d:workers/session:<id>`, which draws one
panel.

- Where the pane decides visibility: `packages/renderer/src/shell/PaneTree.tsx:154-165`. Each
  tab's panel gets `hidden` when `tabId !== active`. So either the active id does not match the
  stored tab for these spellings, or something rendered for the old spelling escapes that panel.
  This has not been traced yet.
- Old spellings are decoded in `packages/renderer/src/shell/tab-id.ts` (`decodeTab`,
  `sessionOfTab`). The desk falls back to the session surface in `DeskStage.tsx` (DK-09's
  `sessionBody`).

Evidence (desk):
[dk-09-b-11-saved-s-tab.png](../evidence/2026-09-23-live/dk-09-b-11-saved-s-tab.png) (`s:` tab:
session over the Workers page),
[dk-09-b-12-old-desk-key.png](../evidence/2026-09-23-live/dk-09-b-12-old-desk-key.png) (old desk
key: the same),
[dk-09-c-02-control-after-reload.png](../evidence/2026-09-23-live/dk-09-c-02-control-after-reload.png)
(new key: one panel).

## Outcome

A pane restored from a saved tree draws exactly one tab body, the active one, whatever spelling
the saved tab uses. This could be done by normalising old spellings to `d:<context>/session:<id>`
on restore, if that is how it gets fixed. Nothing about the new-key path changes.

## Acceptance criteria

- [ ] A saved tree `[s:<id>, <contextPage>]` with the session tab active renders one visible
  tabpanel after restore. Proof: a case in `packages/renderer/src/shell/Shell.test.tsx` that
  counts visible `role="tabpanel"` elements. It fails on main today.
- [ ] The same holds for `[d:<context>/<sessionId>, <contextPage>]`. Proof: a second case in
  the same test.
- [ ] Visual proof: the reload of each old spelling, captured under `../evidence/` beside the
  2026-09-23 screenshots, shows the session alone.

## Comments

2026-09-23 — Filed from the DK-09 live check (new finding 1). The label half of the same
restore is [DK-15](15-old-tab-wears-its-raw-name.md).

# DK-05 — One destination from the Worker row, and the stage methods it deletes

ID: DK-05
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

Brian: "I don't think we need a pair verb at all… when you open a worker, I expect it to be
pairing with it. Like, that's just the default workflow for a worker." And: "all of those methods
from stage I think that are a little bit too specific and can be deleted. We just simplify."

## Problem

A Worker row has four affordances reaching three destinations, two of them named "beside":
the row press opens the session in place, **Pair** opens the desk beside, and ▣ opens the session
beside. The desk-versus-session distinction is carried by neither the glyph nor the word — and it
stops being a distinction at all once the desk is peer regions, because a desk holding only its
conversation *is* the session view. The hovered row also loses its age: the verbs take its place.

## Outcome

One destination, three placements. Pressing the row opens the desk; ▣ opens it beside; ⌘-click
opens it in a new tab. `Pair` is gone and `stage.openSession` with it.

## Acceptance criteria

- [ ] The row press opens the Worker's desk in the focused pane; ▣ beside; ⌘-click as a new tab — all via `stage.open(id, how)`.
- [ ] The `Pair` verb is removed from `contexts/workers/tend.view.tsx`.
- [ ] `stage.openSession` is removed from `RegionStage` (`packages/kit/src/view.tsx`) and every call site moved to `open` — **verifying at each one that a desk tab is the right destination**. This is not a rename: `Shell.tsx:865,871` and `tab-id.ts:33,36` show `open` producing `d:<contextId>/<key>` and `openSession` producing `s:<sessionId>`, distinct `TabRef` variants, so the swap changes what opens and what a persisted pane tree decodes to.
- [ ] `packages/renderer/src/shell/DefaultContextView.tsx:133` is handled deliberately — by its own docstring that view is "the interior a context gets when it ships no view of its own", so it has no `Desk` export and `stage.open(id)` there would open a desk tab nothing can render.
- [ ] `DetachedBoardWindow.tsx:204,216` are left alone: they call an identically named but unrelated `detachedWindowPort().openSession`. A grep-driven change will hit them.
- [ ] The verb column is reserved on every row so hovering shifts no chips and hides no age.
- [ ] Rows without a session (a delegation whose spawn was lost) keep their `Clear` verb unchanged.
- [ ] Rendered evidence of a row at rest and hovered, showing the age present in both.

## Open questions / prerequisites

Also on `RegionStage`, and **not** deleted by this ticket — recorded so the next person does not
have to rediscover them:

- `menuFor` is a hover detail (keeping a row's hover state while its ⋯ menu is open) that the
  shell can own itself.
- `intakeRequest` / `consumeIntake` are the shell asking a page to open its intake form. That is
  not staging, and they sit on a type called Stage. Wrong home rather than wrong existence.
- `open`, `close`, `key` and `sessionMenu` stay — the ⋯ menu is real shell furniture a view
  cannot build.

It depends on no other DK ticket, so it can go first — but it is **not** a trivial rename (see the two criteria about tab kinds above), and persisted pane trees mean a wrong swap is visible to users on next launch.

## Design reference

[The Worker desk — design record](../design.html) §7, and the artboard *The Worker row*.

## Comments

2026-09-09 — The `Pair` verb had only just started rendering when Brian reviewed it; it works, and
is being deleted for better reasons.

# UX-20 — On the phone, ⋯ → Move to… lists the destinations

ID: UX-20
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: PR #307's UI tour, finding 5 (pre-existing on main `c81663e3`)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

On the phone, a session's ⋯ menu offers **Move to…**. Pressing it closes the menu without
listing any context to move to, so a session cannot be moved from the phone. On the desktop the
same press swaps the menu for the list of other contexts. The menu code is the same on main
`c81663e3`; #307 did not change it. The tour sent the phone's move with the same
`sessions.move` verb the desktop's menu sends.

`packages/renderer/src/shell/SessionPane.tsx` holds the menu (`"closed" | "verbs" | "move"`) and
closes it through `useDismiss` when a press lands outside `menuRef`. A likely lead is that on the
phone the menu is drawn somewhere `menuRef` does not contain, or the press that picks **Move to…**
also reads as a dismiss. It is not confirmed.

## Outcome

On the phone, **Move to…** replaces the verbs with the other contexts, as on the desktop, and
picking one moves the session. "No other context" shows when there is none.

## Acceptance criteria

- [x] The root cause is named in a comment on this ticket.
- [ ] A test at phone width with touch: open ⋯, press **Move to…**, and the other contexts are
  listed; picking one sends the move for that context.
- [ ] The desktop menu behaves as before; its existing tests pass unchanged.
- [ ] Visual proof, before on main and after, on the phone, light and dark: ⋯ open, then the
  destinations listed after **Move to…**, then the moved session. The desktop's list is shown once
  for comparison.

## Evidence

The tour's evidence folder:
[`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/`](https://github.com/brianjmeier/tend/tree/claude/provider-feature-linear/backlog/cli-first-citizen/evidence/2026-09-23-307-rulings)
(section 07 and finding 5 in its `README.md`). Open these files there:

- `phone-dark-07-move-verbs.png`: the ⋯ menu with **Move to…**.
- `phone-dark-07-move-destinations.png`: after the press, the menu is gone and nothing is listed.
- `desktop-light-07-move-verbs.png`, `desktop-light-07-move-destinations.png`: the desktop, for
  comparison.
- `phone-dark-07-move-then-revive.webm`: the phone's flow, with the move sent over the verb.

## Comments

- 2026-09-23 — Filed from PR #307's UI tour. Happens on main `c81663e3` too.

- 2026-09-24 — Root cause, verified by [UX-20 PR #333](https://github.com/brianjmeier/tend/pull/333): on the phone, the kit portals the `Menu` sheet to `document.body`, outside `SessionPane`'s `menuRef`. The capture-phase `pointerdown` in `useDismiss` treated a tap on **Move to…** as outside and unmounted the sheet before its `click` could swap in the destinations. The same portal mismatch affected other phone menu rows. #333 makes the kit count a press inside `[data-menu-sheet]` as inside while retaining scrim dismissal; its touch tests fail with that rule removed. The remaining criteria await the unmerged PR's landing.

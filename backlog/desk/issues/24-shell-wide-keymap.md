# DK-24 — A shell-wide keymap takes the desk's keys

ID: DK-24
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-02](02-open-a-region.md) "What is still owed: a shell-wide keymap" (closing proof row #10); [DK-01](01-peer-regions.md) criterion 6 (the window-wide `⌘J` built on `claude/close-gaps-desk`)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

The desk's bindings (`⌘P`, `B`, `⌘J`) belong to the desk and listen on its root. DK-02 says that
is right for scoping, but there is nowhere to see or change the keys, and a document with no focus
has no answer. DK-02 asks that "whoever builds the shell's keymap should take these five with it:
`⌘P`, `⌘L`, `⌘T`, `B`, `⌘J`". No keymap exists in `packages/renderer/src/shell`, and no ticket
carries it ([closing proof](../../closing-proof-2026-09-23.md), DK-02 row #10: "NOT DONE, no
home").

The 2026-09-23 gap pass made `⌘J` window-wide without a keymap. `desk-compose-key.ts` answers from
the desk on screen that last held focus, or else the first one mounted, using `DeskProps.active`
from the shell. It asked Brian whether a shell keymap should own this instead.

## Outcome

The shell has one keymap. A view's desk registers its keys with it rather than listening on the
window. The shell decides which desk answers a press by the pane that has focus, and the keys can
be seen in one place.

## Acceptance criteria

- [ ] Brian confirms the shell should own the desk's keys (why this is `needs-triage`), and whether
  `desk-compose-key.ts` is replaced or kept.
- [ ] One keymap in the shell. A view's desk declares its bindings through `DeskProps`, never with
  a window listener of its own. Tend interprets nothing about what a binding does.
- [ ] The focused pane decides which desk answers. Two desks in split tiles never both answer one
  press, and a desk in a hidden tab never answers (today's `⌘J` tests keep passing).
- [ ] The existing `⌘P`, `B` and `⌘J` desk tests pass unchanged in behaviour. `⌘L`/`⌘T` follow
  [DK-25](25-bind-cmd-l-and-cmd-t.md).
- [ ] The keys are listed somewhere a person can read them (the palette or Settings).

## Comments

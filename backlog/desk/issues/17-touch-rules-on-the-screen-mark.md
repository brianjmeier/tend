# DK-17 — Key the editor's touch rules on the screen mark, not a React-toggled class

ID: DK-17
Status: needs-info
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-06](06-ipad.md) review pass, "not taken" (closing proof row #15); the 2026-09-23 desk gap pass
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The editor's touch sizing (the 44px lens line and its verbs) is the `cm-tend-touch` class, toggled
by a prop and an effect in `packages/kit/src/file-editor.tsx`. It restates the one bit `<html>`
already carries as `data-phone`/`data-tablet`, which the stylesheet's `touch:` variant already keys
on. DK-06 declined the simplification because it "needs a live check that style-mod substitutes `&`
in an ancestor selector". That was the agent's call; there is no Brian decision and no ticket
([closing proof](../../closing-proof-2026-09-23.md), DK-06 row #15: "Declined, no home").

## Outcome

The stylesheet keys on the screen mark, and the prop, the effect and the class go.

## Acceptance criteria

- [ ] Brian says the simplification is wanted at all (this is why the ticket is `needs-info`). If
  he declines it, close this ticket as `wontfix` with his words.
- [ ] A live check that style-mod substitutes `&` in an ancestor selector, recorded here.
- [ ] The DK-06 touch tests ("an iPad's editor wears the touch mark…", "a desk's editor does
  not…") rewritten to the new rule and passing.
- [ ] The iPad evidence frames (`backlog/desk/evidence/dk-06-*.png`) unchanged.

## Comments

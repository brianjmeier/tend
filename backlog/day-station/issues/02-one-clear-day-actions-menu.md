# DAY-02 — Make Day's header actions one clear menu

ID: DAY-02
Status: needs-triage
Type: design
Priority: alpha
Created: 2026-09-29
Blocked by: none
Spec: [Day station plan](../plan.md)

## Problem

The installed Day header shows two adjacent `⋯` controls. One opens Day's
authored actions, while the other opens the generic station actions. Brian
noticed the duplication and cannot tell which one holds the action he needs.

## Outcome and acceptance

- Present one clearly labelled entry point for Day and station actions in the
  Day header. Keep the action owners and permissions intact; composing menus in
  the renderer must not make core interpret Day-specific content.
- Group actions by their purpose and keep destructive actions separated. Do
  not show the same action twice.
- Verify the menu in light and dark modes, keyboard navigation, and the
  installed desktop app.

## Open question

Decide the exact grouping after a small UI comparison. The likely direction
is one header menu with Day actions first and generic station actions beneath
them, but Brian has not approved a detailed menu layout.

## Comments

2026-09-29 — Brian reported “there are also two three dot menus haha” while
using Day. The duplicate controls were visible in installed alpha.57.

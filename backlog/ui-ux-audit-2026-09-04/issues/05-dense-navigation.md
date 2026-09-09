# UX-05 — Verify session identity in dense navigation

ID: UX-05
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Long titles, repeated status text and overflow entries may make sessions hard to distinguish in narrow or dense navigation.

## Outcome

Implement Fable’s navigation/menu proposals so users can find a session and retain their location across sidebar, overflow, search and detail.

## Acceptance criteria

- [ ] TDA-14, TDA-21–23 and TDA-33–34: implement gone-link identity, correct tab/context menus, action order, usable history and rail sizing.

- [ ] Verify the audit's disabled-arrow observation against existing per-pane history; exercise activation, back/forward, close/removal and phone back. Fix reproduced integration defects rather than assuming history is absent.
- [ ] Improve proportional row/rail space for meaningful titles, expose full model and session identity on touch/keyboard, and preserve authored related-session access at phone widths.

- [ ] Find a named session among long and similar titles at minimum desktop width, phone and tablet sizes.
- [ ] Exercise overflow and search, open the session and return; record the path and any lost context.
- [ ] Verify the full session identity is available when visible labels truncate, including keyboard focus where relevant.
- [ ] Attach current observations and propose changes only for confirmed identification or navigation failures.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX05 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

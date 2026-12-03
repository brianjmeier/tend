# UX-05 — Verify session identity in dense navigation

ID: UX-05
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: medium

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

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#81 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend navigation/identity work; one slice already shipped, remainder is bounded UI work.

Out of date:

- TDA-14 / UX-05-1 ('gone-link identity') is implemented and tested — commit ac8c294d, 'a gone link still says what it was', with harness states gone-links (+dark) at multiple layouts. The ticket's acceptance criterion bundling 'TDA-14, TDA-21-23 and TDA-33-34' should be split so the landed TDA-14 slice isn't re-done.

Definition gaps:

- The ticket doesn't mention that TDA-14 (gone-link identity) already landed, so an agent picking this up may re-verify or re-implement work that's done rather than focusing on the remaining criteria (rail sizing, history, overflow/search).

Proposed acceptance criteria:

- [ ] Mark TDA-14/UX-05-1 as landed (cite commit ac8c294d) and scope remaining work to TDA-21-23, TDA-33-34: tab/context menus, action order, history, and rail sizing.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

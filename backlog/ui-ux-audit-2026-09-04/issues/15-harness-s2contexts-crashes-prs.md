# UX-15 — Harness drift: `state=shell&layout=s2contexts` crashes the example PRs view

ID: UX-15
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: found by the 2026-09-23 UX gap pass for [UX-09](09-context-view-recovery.md) (unrelated to UX-09's states)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The Stage-2 PRs draw in `tooling/visual/src/visual-fixtures.ts` no longer matches
`examples/contexts/brian/contexts/prs/tend.view.tsx`. As a result,
`visual.html?state=shell&layout=s2contexts` renders the PRs view as crashed ("rows is not
iterable"). UX-09's states open Workers alone and are unaffected, but any evidence taken from that
layout is wrong.

## Outcome

Every catalogued harness state and layout renders without a view failure, unless the state names
one.

## Acceptance criteria

- [ ] The Stage-2 PRs fixture draw matches the current view's props.
- [ ] A `visual-fixtures` test walks the layouts × states and asserts there is no
  `data-view-failure` except where the state declares one.

## Comments

# CH-01 — Promote the chat components to the kit with pins

ID: CH-01
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)

## Problem

The chat panel, composer foot, tool cards and dialog cards live in the
renderer as shell furniture; the plan's §7 deferred promoting anything to
`tend/ui` with pins (D7). CFG-01's public composition surface has nothing
public to compose until this lands.

## Outcome

The conversation's presentational parts are kit components with pinned
contracts, so CFG-01 can replace a footer or loading state through the public
surface and an authored context can drop them in.

## Acceptance criteria

- [ ] Move the presentational chat components into `packages/kit` with
  contrast and design-system tests green; controller and subscription stay
  with the renderer owner.
- [ ] Pin the props that CFG-01 declares replaceable; the kit never imports
  application implementation (`check-deps`).
- [ ] The default UI renders from the promoted components with no visual
  change (visual harness evidence).

## Open questions / prerequisites

Do this before or with CFG-01's first vertical proof, not after.

## Comments

2026-09-09 — Opened from LD-06 (D7 kit promotion + pins).

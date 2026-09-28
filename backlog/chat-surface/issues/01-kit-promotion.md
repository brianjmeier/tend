# CH-01 — Promote the chat components to the kit with pins

ID: CH-01
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: medium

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

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **needs-triage — kit exports and the 2026-09-14 ADR exist; check the three criteria, then close or narrow** (launch-critical).
Ranked **#46 (P2)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — This is a closing pass: the implementation is already in the tree (evidence in the ADR and the kit source); the remaining work is ticking boxes against existing evidence, not writing code.

Out of date:

- Status: ready-for-agent, but docs/adr/2026-09-14-conversation-composition.md (2026-09-14, on main via commit 27c8a4d4) records this as implemented ('scoped CFG-01/CH-01 composition and widgets; awaiting review'); packages/kit/src/chat.tsx and conversation.tsx already contain the promoted, pinned presentational components (Composer, ComposerFooter, DefaultConversationFooter/Activity/InitialLoading/Widget) exported from packages/kit/src/index.ts.

Definition gaps:

- No confirmation that the visual harness (tooling/visual/src/configurable-chat-fixture.tsx) was diffed to show 'no visual change' specifically against CH-01's own criterion
- No confirmation check-deps/design-system contrast tests were run clean post-landing (tooling/check-boundaries.ts errored in this sandbox on an unrelated TS version mismatch, so it could not be re-run here)

Proposed acceptance criteria:

- [ ] Re-run the visual harness's configurable-chat fixture and confirm pixel/DOM parity with the pre-promotion default UI
- [ ] Run check-boundaries (or its current equivalent) and confirm packages/kit/src imports no application implementation

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

# SDK-09 — Board-authoring verbs in the kit

ID: SDK-09
Status: done
Created: 2026-09-20
Type: task
Priority: unprioritized
Blocked by: none
Spec: [SDK generality](../spec.md)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

`examples/contexts/brian/lib/board-actions.ts` (109 lines) and
`lib/board-authoring/{relative-placement,mermaid-flowchart}.ts` (327 lines)
are two generic verbs over `tend.board` — `boardPlace` (a shape at a
relative position: beside, below, inside) and `boardFlowchart` (a Mermaid
flowchart drawn as frames and arrows) — "shared by every context whose agents
hold a board" (`docs/board-helpers.md:3`). Two contexts mount them
(Workers, PRs); every other author would write them again. They know nothing
of Brian's workflow: they are Tend's.

## Outcome

`tend/kit` exports `boardPlace` and `boardFlowchart` with today's signatures
and refusal sentences; `board-actions.ts` becomes two re-exports and then
goes. Determinism holds: the verbs are pure over the board's shapes, no model
decides a placement.

## Acceptance criteria

- [x] Board-action and helper tests run against the kit's exports; the old
      copies test is deleted with the two copies.
- [x] The workers and prs bundles drop `board-authoring/*` from their reach
      (`source-collection.test.ts`).
- [x] Kit export promised on the context-view surface table before install
      (the alpha gate).

## Comments

- 2026-09-20 — filed from the architecture round (§4.4). Ruling for Brian:
  kit or SDK? The round says kit (view-safe, no daemon state).

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **needs-triage**.
Ranked **#24 (P1)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · low effort — This is close to a pure code move: the two modules already have passing tests (`board-actions.test.ts`, `board-authoring/copies.test.ts`) that the ticket says should pass unchanged against the new kit export location — low ambiguity, one or two packages.

Needs Brian:

- Kit vs SDK placement — the ticket says the architecture round already recommends kit (view-safe, no daemon state) and just needs Brian's sign-off, not a fresh decision.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

2026-09-24 — Brian chose `tend/kit` for these helpers. The reviewed move and
surface-table promise landed through PR #377, a linear replacement for #293;
focused kit/board/acceptance tests, types/dependencies and builds passed.

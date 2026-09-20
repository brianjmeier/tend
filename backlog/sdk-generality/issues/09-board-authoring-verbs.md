# SDK-09 — Board-authoring verbs in the kit

ID: SDK-09
Status: needs-triage
Type: task
Priority: unprioritized
Blocked by: none
Spec: [SDK generality](../spec.md)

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

- [ ] `lib/board-actions.test.ts` and `board-authoring/copies.test.ts` pass
      against the kit's exports unchanged.
- [ ] The workers and prs bundles drop `board-authoring/*` from their reach
      (`source-collection.test.ts`).
- [ ] Kit export promised on the context-view surface table before install
      (the alpha gate).

## Comments

- 2026-09-20 — filed from the architecture round (§4.4). Ruling for Brian:
  kit or SDK? The round says kit (view-safe, no daemon state).

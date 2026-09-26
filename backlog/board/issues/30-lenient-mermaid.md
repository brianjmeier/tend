# BD-30 — The flowchart reader accepts the Mermaid agents actually write

ID: BD-30
Status: done
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [ST-08](../../stations/issues/08-board-authoring-is-tends.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 5
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

Of 24 common flowchart idioms, 19 refuse: `graph TD`, `flowchart TB` (Mermaid's own synonym for TD),
RL/BT, chains `A --> B --> C`, `A --> B & C`, `A -- yes --> B`, `-.->`, `==>`, `---`, `A((start))`,
`A([start])`, `A[(store)]`, parentheses inside a label (even quoted), `%%` comments, `subgraph`,
`classDef`, a target named by bare id, ids containing "-", and ids over 24 characters. Several errors
blame labels for an arrow-syntax problem. Every refusal costs the agent a turn, and many agents then
give up and hand-place shapes or put Mermaid in chat.

Code: `mermaid-flowchart.ts:29-31` (`isPlainLabel`), `:46-52` (header regex), `:73-104` (split on
`-->` only; ids ≤ 24). The skill text (`packages/tend/src/agent-guidance.ts:92-96`, and the Workers copy
in `examples/contexts/brian/contexts/workers/board-guidance.ts`) says "no edge chains, subgraphs or
styles"; models write the Mermaid they know regardless.

Evidence: the audit's [parse.ts](../evidence/2026-09-23-audit/agent-drawings/parse.ts) table (only "colon label", "question", "code label" and "slash"
parse).

## Outcome

The reader accepts `graph` and `flowchart` with TD, TB, LR, RL and BT (flipping coordinates for RL and
BT); chains and `&`; `-- text -->`, `-->|text|`, `-.->`, `==>`, and `---` as a line; `((x))`, `([x])` and
`[(x)]` as an ellipse or rect; any characters inside quoted labels and balanced parentheses in unquoted
ones; ids with "-" up to 64 characters; a bare-id target labelled with its id. `%%` comments and
`style`, `classDef`, `click` and `linkStyle` lines are ignored and reported in `unsaid`. Each refusal
names the construct it refused and the accepted spelling.

## Acceptance criteria

- [x] The audit's 24-idiom table parses, except `subgraph` ([BD-37](37-subgraph-frames.md)). Proof: a
  table-driven case in `mermaid-flowchart.test.ts`.
- [x] Three invalid inputs refuse with a message that names the construct and the accepted spelling.
  Proof: `mermaid-flowchart.test.ts`.
- [x] A drawing made from each new spelling reads back through WB-06's `flowchartSource` as canonical source
  that re-parses to the same shapes. Proof: `flowchart-revision.test.ts`.
- [x] The guidance no longer says "no edge chains" in either copy. Proof: a text check in the guidance test.

## Scope and non-goals

Still no script, click behaviour or styling (WB-03's rule). Only flowcharts; other Mermaid diagram
families stay out.

## Existing tickets

Extends [WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md) and [WB-06](../../whiteboard/issues/06-mermaid-round-trip.md) (both built); lands after [ST-08](../../stations/issues/08-board-authoring-is-tends.md) so the reader changes once.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-24 — The reviewed reader landed through PR #379, a linear replacement
for #310. The table covers 23 of 24 idioms, leaving `subgraph` for BD-37;
canonical reread, refusal and both guidance-copy tests pass. Focused tests,
types/dependencies and desktop/mobile/sidecar builds passed at the exact head.

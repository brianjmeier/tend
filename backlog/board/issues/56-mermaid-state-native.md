# BD-56 — `stateDiagram-v2` converts to native shapes: states are boxes and transitions are arrows

ID: BD-56
Status: done
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-53](53-mermaid-diagram-shapes.md), [BD-54](54-mermaid-er-native.md) (the generalised read-back); soft: [BD-37](37-subgraph-frames.md) (composite states)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: the board supports all of Mermaid (hybrid)", native conversion for the box-and-line types
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

After [BD-53](53-mermaid-diagram-shapes.md), a state diagram is one opaque drawing. A state machine is
the drawing a person most often wants to rearrange or annotate while an agent explains it. It is boxes
and arrows.

## Outcome

`tend/kit` gains `mermaid-state.ts`, which `boardMermaid` calls for a `stateDiagram-v2` or
`stateDiagram` source. It reuses the patterns of the flowchart reader, the layout (BD-24–33) and
placement, as [BD-54](54-mermaid-er-native.md) lists them. It also reuses BD-54's generalised read-back
and revision.

### What maps to native shapes

| Mermaid | Native |
| --- | --- |
| A state: `Still`, `state "Moving fast" as Moving`, or `Moving : description` | A `rect`. The first line is the state's name or its `as` label, followed by its description lines. |
| `[*]` as a source | The start: a small `ellipse` with no text |
| `[*]` as a target | The end: a small `ellipse` with no text. Start and end are told apart by id. |
| A transition, `A --> B` or `A --> B : event` | An `arrow` bound from A to B, with the event as its text |
| `state X <<choice>>` | A `diamond` with no text |
| `state X <<fork>>` or `<<join>>` | A thin `rect` bar with no text, across the flow |
| `direction TB`, `BT`, `LR` or `RL` | The layout direction |
| A composite state, `state X { … }`, one level deep | Once [BD-37](37-subgraph-frames.md) has landed: a titled frame around its states, with its own start and end |
| `%%` comments | Ignored, and reported in `unsaid` |

### What refuses until a native mapping exists

- Composite states, until BD-37 lands. Nested composite states continue to refuse after that.
- Notes (`note right of X` and `note left of X`, one line or a block).
- Concurrency: the `--` separator inside a composite state.
- Styling: `classDef`, `class`, `:::` and `style`.
- Configuration: front-matter config and `%%{init}%%`.

A new source that uses any of these refuses before `board.patch`, naming the construct. Previously
stored BD-53 blocks remain readable and editable as source until explicit conversion under
[BD-61](61-convert-existing-mermaid-shapes.md).

## Acceptance criteria

- [x] Every `mermaid-example` on the docs page at the pinned version's tag either converts or refuses
  before writing with its unsupported construct named. Proof: a table-driven case in
  `mermaid-state.test.ts`.
- [x] Two transitions between the same states with different events stay two arrows, and neither label
  sits on the other. Proof: the same test, and [BD-27](27-edge-labels-on-their-arrow.md)'s label check.
- [x] **Round trip, as in WB-06.**
  - A converted diagram reads back as canonical `stateDiagram-v2` source that re-parses to the same
    shapes. A `stateDiagram` header reads back as `stateDiagram-v2`, which Mermaid draws the same.
  - The start and the end read back as `[*]`.
  - An unchanged source is an empty patch with `unchanged: true`.
  - Hand edits survive a revision that renames an event, and are listed in `unsaid`.
  - An arrow rewired to a foreign shape refuses and names it.

  Proof: `mermaid-state.test.ts`, `mermaid-state-revision.test.ts`, and the `boardMermaid`
  action route tests.
- [x] A new scorecard fixture (six states, a choice, a fork and join, and a loop back) scores `through`
  0. Proof: [BD-23](23-drawing-scorecard.md)'s scorecard.
- [x] **Visual proof.** For the fixture: the agent's image, and desktop and iPad screenshots after Fit,
  each beside a static restored legacy BD-53-format BoardRecord fixture with the identical source.
  The current writer refuses new opaque inserts; the fixture is loaded through `decodeBoard`.
  This is constructed test data, not historical user data. The files go under
  `backlog/board/evidence/BD-56/`.

## Scope and non-goals

No history states and no double-circle end marker; the end is an ellipse. Nothing is converted halfway.

## Existing tickets

The composite-state frame is [BD-37](37-subgraph-frames.md)'s frame. If [BD-22](22-groups.md)'s ruling
("a frame, not a group") changes what a frame is, this follows it.

## Needs Brian

None.

## Defaults taken

- **Start and end.** Small ellipses, 20×20, with no text. Constants.
- **Keys.** Transitions are keyed on their ordered state pair and their position among that pair's
  transitions. The type, start and end are read from the id scheme. One key function.

## Comments

2026-09-23 — Filed from Brian's ruling. Syntax from the Mermaid 12.0.0 docs page `stateDiagram.md` at
the tag.

2026-09-26 — BD-60 supersedes the diagram-shape fallback for new writes. Unsupported syntax now refuses;
legacy BD-53 blocks remain available for explicit BD-61 conversion.

2026-09-26 — Root review added a red-first refusal for standalone foreign Mermaid headers inside state source; a literal `state mindmap` remains supported. The exact-source visual comparison now loads a constructed static legacy BoardRecord through the decoder, not a new opaque add through the current writer. Physical iPad Safari/Pencil remains the separate BD-52 checkpoint.

2026-09-26 — Native state insertion, canonical readback and revision, shared action routing, and guidance
are complete in the isolated BD-56 branch. All 21 literal `mermaid-example` fences at the pinned tag
convert or refuse by construct; 1,020 graph/direction round trips include BT/RL cycles. The six-state
fixture scores `through`, crossings, strays and label overlaps at 0. `backlog/board/evidence/BD-56/`
holds the agent image plus desktop and iPad-size Chrome BoardCanvas captures after Fit. Its side-by-side
comparison loads an exact-source static legacy BoardRecord through the decoder, without a current
`board.patch` opaque add. The committed BD-53 source/screenshot remain cited as historical provenance,
not represented as that constructed fixture. A physical iPad Safari check remains not run.

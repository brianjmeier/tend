# BD-55 — `classDiagram` converts to native shapes: classes are boxes and relations are arrows

ID: BD-55
Status: done
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-53](53-mermaid-diagram-shapes.md), [BD-54](54-mermaid-er-native.md) (the generalised read-back), [BD-58](58-arrow-ends-and-dash.md) (arrow ends and dash)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: the board supports all of Mermaid (hybrid)", native conversion for the box-and-line types
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

After [BD-53](53-mermaid-diagram-shapes.md), a class diagram is one opaque drawing. Nobody can move one
class, link it, point at it, or revise it through WB-06's diff. The diagram is boxes and arrows.
Mermaid's class relations differ by their ends and their stroke: hollow triangles, diamonds, dashed
lines. [BD-58](58-arrow-ends-and-dash.md) gives board arrows those ends and the dash, as Brian ruled on
2026-09-23, so every relation can be native.

## Outcome

`tend/kit` gains `mermaid-class.ts`, which `boardMermaid` calls for a `classDiagram` source. It reuses
the patterns of the flowchart reader, the layout (BD-24–33) and placement, as
[BD-54](54-mermaid-er-native.md) lists them. It also reuses BD-54's generalised `boardMermaidSource` and
`boardMermaidRevise`, with the type read from the id scheme.

### What maps to native shapes

| Mermaid | Native |
| --- | --- |
| A class: `class Animal`, `class Animal["Label"]`, or `class Square~Shape~` | A `rect`. The first line is the name (or label), with generics kept as written. Then comes the annotation line (`<<interface>>`) if there is one, then one line per member exactly as written (`+String name`, `+getArea()$ double`, `-List~int~ ids`). The box is sized to its text. |
| A member added by a statement, `Animal : +int age` | A line in that class's box. It reads back inside a `class Animal { … }` block. |
| Any relation, `A <end><stroke><end> B` | An `arrow` bound from A to B as written, with both ends given explicitly ([BD-58](58-arrow-ends-and-dash.md)) |
| The end markers | `<\|` or `\|>` → `triangle`; `*` → `filled-diamond`; `o` → `diamond`; `<` or `>` → `arrow`; no marker → `none` |
| The stroke | `--` → solid; `..` → `dash: true` |
| Inheritance `<\|--`, composition `*--`, aggregation `o--`, association `-->`, solid link `--`, dependency `..>`, realization `..\|>`, dashed link `..` | Each is the rows above: for example, `Animal <\|-- Duck` is an arrow from Animal to Duck with `fromHead: "triangle"` and `toHead: "none"` |
| Two-way relations (`<\|--\|>`, `*--*`, `<-->` and so on) | Heads at both ends |
| A label, `A --> B : owns` | The arrow's text |
| Cardinality, `A "1" --> "*" B` | The label reads `1 owns *` (cardinalities on either side of the label) |
| `direction TB`, `BT`, `LR` or `RL` | The layout direction |
| `%%` comments | Ignored, and reported in `unsaid` |

### What refuses until a native mapping exists

- Lollipop interfaces (`()--` and `--()`).
- Notes (`note` and `note for`).
- `namespace … { }`, until [BD-37](37-subgraph-frames.md)'s frame lands, when a one-level namespace
  becomes a titled frame. Nested namespaces continue to refuse.
- Interaction: `click`, `link` and `callback`.
- Styling: `style`, `classDef`, `cssClass` and `:::`.
- Configuration: front-matter config and `%%{init}%%`.

A new source that uses any of these refuses before `board.patch`, naming the construct. Previously
stored BD-53 blocks remain readable and editable as source until explicit conversion under
[BD-61](61-convert-existing-mermaid-shapes.md).

## Acceptance criteria

- [x] Every `mermaid-example` on the docs page at the pinned version's tag either converts or refuses
  before writing with its unsupported construct named. Proof: a table-driven case in
  `mermaid-class.test.ts`.
- [x] Members, generics, annotations, visibility markers and classifiers (`$`, `*`) survive in the box
  and in the read-back exactly as written. Proof: the same test.
- [x] **Round trip, as in WB-06.**
  - A converted diagram reads back through `boardMermaidSource` as canonical `classDiagram` source that
    re-parses to the same shapes.
  - An unchanged source is an empty patch with `unchanged: true`.
  - Hand moves, colours, links and hand routes survive a revision that adds a member, and are listed in
    `unsaid`.
  - A box line that is not a member, or a relation rewired to a foreign shape, refuses and names the
    shape.

  Proof: `mermaid-class.test.ts`.
- [x] Each of the eight relation types, and a two-way relation, converts to the right ends and stroke,
  and reads back as the same arrow spelling. Proof: a table-driven case in `mermaid-class.test.ts`.
- [x] A new scorecard fixture (six classes, an inheritance tree and two associations) scores `through` 0.
  Proof: [BD-23](23-drawing-scorecard.md)'s scorecard.
- [x] **Visual proof.** For the fixture: the agent's image, and desktop and iPad screenshots after Fit,
  each beside a previously stored BD-53 legacy fixture, not a new opaque insertion. The files go under
  `backlog/board/evidence/BD-55/`.

## Scope and non-goals

The members are not split into a separate compartment shape: a box's text holds them. Nothing is
converted halfway.

## Existing tickets

This extends the flowchart helpers of [WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md) and
[WB-06](../../whiteboard/issues/06-mermaid-round-trip.md). [BD-58](58-arrow-ends-and-dash.md) supplies
the ends and the dash, which [BD-54](54-mermaid-er-native.md) also uses for ER's dashed relationships.

## Needs Brian

None. Brian ruled yes on the arrow ends and the dash on 2026-09-23 ([decisions](../../decisions.md),
"Mermaid follow-up rulings"). They are [BD-58](58-arrow-ends-and-dash.md).

## Defaults taken

- **Id scheme.** The converter writes the type into the id scheme, as BD-54 does. One function.
- **Relation keys.** A relation is keyed on its ordered class pair and its position among that pair's
  relations. One key function.

## Comments

2026-09-23 — Filed from Brian's ruling. Syntax from the Mermaid 12.0.0 docs page `classDiagram.md` at the
tag.

2026-09-23 — Brian ruled yes on the arrow ends and the dash. They are filed as
[BD-58](58-arrow-ends-and-dash.md), and this ticket is ready-for-agent behind it. Inheritance,
composition, aggregation, realization and dependency now convert to native shapes.

2026-09-26 — The isolated BD-55 review branch has native class insertion, generalized source/read/revise
dispatch, guidance and a scorecard fixture. The exact Mermaid `mermaid@12.0.0` class docs page has 33
`mermaid-example` fences; the table test converts each supported example or names the refused construct.
Class relation arrows retain both ends and their dash. Native arrow text cannot preserve arbitrary quoted
cardinality boundaries, so insertion accepts documented one-token cardinalities and refuses ambiguous
one-sided labels before writing. Round-trip and unchanged-revision tests cover the accepted spelling.
[BD-55 evidence](../evidence/BD-55/README.md) has the agent image, score, desktop Fit and iPad-size Chrome
touch Fit comparisons against the same source as a legacy diagram shape. Physical iPad Safari/Pencil
remains the separate BD-52 device gate.

2026-09-26 — Review found that geometric direction voting loses BT/RL when cycle votes cancel. Native
class node IDs now carry TB/BT/LR/RL, and tests replay all four directions for cycles and disconnected
classes with identical shapes and an empty unchanged revision. Review also found Mermaid's `<br>` label
formatting would appear literally in a native box; HTML and Markdown formatting in labels, members and
relations now refuses before any board write, while the pinned plain `Car with *! symbols` example still
converts. A coloured second relation survives deletion and restoration of its first parallel sibling.

2026-09-26 — BD-60 supersedes the diagram-shape fallback for new writes. Unsupported syntax now refuses;
legacy BD-53 blocks remain available for explicit BD-61 conversion.

2026-09-26 — Root review of the completed branch added a cross-module round-trip check for all 16 supported examples in the 33-example pinned docs table. A separate 1,600-case same-pair relation revision sweep and TB/BT/LR/RL cycle replay passed. Exact-head focused tests, types, dependencies and visual evidence passed; this closes BD-55 while physical iPad Safari remains BD-52.

# BD-54 — `erDiagram` converts to native shapes: entities are boxes and relationships are lines

ID: BD-54
Status: done
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-53](53-mermaid-diagram-shapes.md), [BD-58](58-arrow-ends-and-dash.md) (the dashed relationships only); soft: [BD-26](26-layered-layout.md), [BD-27](27-edge-labels-on-their-arrow.md), [BD-28](28-ports-and-separate-channels.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: the board supports all of Mermaid (hybrid)", native conversion for the box-and-line types
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

After [BD-53](53-mermaid-diagram-shapes.md), an ER diagram is one opaque drawing. The person cannot drag
one entity, recolour it, link it to a session or point an arrow at it. An agent cannot revise one entity
with [WB-06](../../whiteboard/issues/06-mermaid-round-trip.md)'s diff, so it must rewrite the whole
source. An ER diagram is boxes and lines. Brian ruled that each such type gets its own native
conversion.

## Outcome

`tend/kit` gains `mermaid-er.ts`. `boardMermaid` calls it for an `erDiagram` source, and when it accepts
the whole source the result is ordinary shapes.

**What it reuses.**

- **From the flowchart reader** (WB-03, [BD-30](30-lenient-mermaid.md)):
  - the statement splitter;
  - refusals that name the construct and the accepted spelling;
  - namespaced ids and collision refusal;
  - the `BOARD_MAX_SHAPES` budget.
- **From the layout** (BD-24–33): box sizing ([BD-25](25-boxes-sized-to-labels.md)), ranks and crossings
  ([BD-24](24-sources-on-first-rank.md), [BD-26](26-layered-layout.md)), edge labels
  ([BD-27](27-edge-labels-on-their-arrow.md)), ports ([BD-28](28-ports-and-separate-channels.md)), the
  `elbow` route ([BD-29](29-one-connector-style.md)), and wrapping ([BD-33](33-wrap-long-flows.md)).
- **From placement:** `relativePlacement` and `vacantExtent`.

**Reading back.** This ticket, as the first converter after flowcharts, generalises WB-06's read-back and
revision into `boardMermaidSource` and `boardMermaidRevise`:

- They read a namespace's diagrams, in whatever type the converter wrote, and patch only the difference.
- `boardFlowchartSource` and `boardFlowchartRevise` keep their names, as aliases.
- The type is read from the id scheme the converter writes. Nothing is stored beside the board, which is
  WB-06's rule.

### What maps to native shapes

| Mermaid | Native |
| --- | --- |
| An entity, `CUSTOMER` or the alias form `c["Customer Account"]` | A `rect`. The first line is the entity's name, or its alias. Then comes one line per attribute exactly as written (`string driversLicense PK "The license #"`, `string(99) firstName`, `string? middleName`, `string carRegistrationNumber PK, FK`). The box is sized to its text. |
| An entity with no attributes and no relationships | A `rect` on the first rank |
| An identifying relationship, `A \|\|--o{ B : places` (or `A only one to zero or more B : places`) | A `line` (no head, since a relationship has no direction), bound from A to B. Its label is `<A's cardinality> <label> <B's cardinality>`, such as `1 places 0..*`. |
| Cardinality markers and their aliases | `\|o`/`o\|` → `0..1`; `\|\|` → `1`; `}o`/`o{` → `0..*`; `}\|`/`\|{` → `1..*`. The word aliases (`only one`, `zero or more`, `1+`, `many(0)` and the rest) read the same way. |
| A relationship from an entity to itself | A line that loops, as the flowchart's self-cycle does (`selfLoopPoints`) |
| Several relationships between the same two entities | One line each. [BD-28](28-ports-and-separate-channels.md)'s ports keep them apart. |
| `direction TB`, `BT`, `LR` or `RL` | The layout direction, with RL and BT flipped as in BD-30 |
| A non-identifying relationship, `A }o..o{ B : is` (or `optionally to`) | The same `line`, with `dash: true` ([BD-58](58-arrow-ends-and-dash.md)). The read-back spells `..`. |
| `%%` comments | Ignored, and reported in `unsaid` |

### What refuses until a native mapping exists

A new source that uses any of these refuses before `board.patch`, naming the unsupported construct.
An existing BD-53 block remains readable and editable as source until explicit conversion under
[BD-61](61-convert-existing-mermaid-shapes.md):

- **`subgraph … end`**, until [BD-37](37-subgraph-frames.md)'s frame lands, when a one-level subgraph
  becomes a titled frame. Nested subgraphs continue to refuse.
- **Styling:** `style`, `classDef`, `class` and `:::`.
- **Markdown-formatted labels.**
- **Configuration:** front-matter config, `%%{init}%%`, `accTitle` and `accDescr`. A front-matter
  `title` refuses until [BD-36](36-guidance-checks-content.md)'s title exists.

## Acceptance criteria

- [x] Every `mermaid-example` on the docs page at the pinned version's tag either converts to native
  shapes or refuses before writing with its unsupported construct named. The
  page's first example, which uses `..`, converts with a dashed line. So do "Attributes", "Attribute
  Keys and Comments", "Entity Name Aliases", "Optional attribute types" and "Direction". Proof: a table-driven case in `mermaid-er.test.ts`.
- [x] Every cardinality marker and every word alias maps to the right label on both ends. Proof: the same
  test.
- [x] **Round trip, as in WB-06.**
  - A converted diagram reads back through `boardMermaidSource` as canonical `erDiagram` source (symbol
    markers, attribute blocks) that re-parses to the same shapes.
  - An unchanged source is an empty patch with `unchanged: true`.
  - Hand moves, colours, links and hand routes survive a revision that renames an attribute, and are
    listed in `unsaid`.
  - A hand edit the lens cannot spell refuses and names the shape, pointing at `board.patch`: a box line
    that is not an attribute, or a line rewired to a foreign shape.

  Proof: `flowchart-revision.test.ts`'s pattern, in `mermaid-er.test.ts`.
- [x] Flowchart read-back and revision are unchanged through the generalised helpers. Proof: the
  existing `flowchart-revision.test.ts` passes untouched.
- [x] A non-identifying relationship converts to a dashed line and reads back as `..`. Proof:
  `mermaid-er.test.ts`.
- [x] A new scorecard fixture (five entities, six relationships, one self-relationship) scores `through`
  0 and has no label on a stroke. Proof: [BD-23](23-drawing-scorecard.md)'s scorecard.
- [x] The guidance's `boardMermaid` line says ER diagrams become native shapes. Proof: the guidance text
  test.
- [x] **Visual proof.** For the fixture: the agent's image (`boardToImage`), and screenshots on the
  desktop and the iPad after Fit, each beside a previously stored BD-53 legacy fixture, not a new opaque insertion. Also one
  video that drags an entity and shows its lines follow. The files go under
  `backlog/board/evidence/BD-54/`.

## Scope and non-goals

No crow's-foot heads: cardinality is carried by the label. Nothing is converted halfway: a source is
native or it refuses before writing.

## Existing tickets

This extends [WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md) and
[WB-06](../../whiteboard/issues/06-mermaid-round-trip.md) to a second type.
[BD-55](55-mermaid-class-native.md)–[BD-57](57-mermaid-mindmap-native.md) reuse this ticket's
generalised read-back.

## Needs Brian

None. Brian ruled yes on the dash on 2026-09-23 ([decisions](../../decisions.md), "Mermaid follow-up
rulings"); it is [BD-58](58-arrow-ends-and-dash.md).

## Defaults taken

- **Id scheme.** The converter writes the type into the id scheme (`<namespace>:<index>:er:<entity>`,
  with the exact spelling left to the implementer), so the read-back knows the type from the shapes
  alone. One function.
- **Relationship keys.** A relationship is keyed on its entity pair and its position among that pair's
  relationships. So relabelling one is an edit, and reordering two between the same pair is a removal
  and an addition. One key function.
- **Cardinality labels.** `0..1`, `1`, `0..*` and `1..*`. One table.

## Comments

2026-09-23 — Filed from Brian's ruling. Syntax from the Mermaid 12.0.0 docs page
`entityRelationshipDiagram.md` at the tag.

2026-09-23 — Brian ruled yes on the dash. Non-identifying relationships convert to dashed lines through
[BD-58](58-arrow-ends-and-dash.md).

2026-09-26 — BD-60 supersedes the diagram-shape fallback for new writes. Unsupported syntax now refuses;
legacy BD-53 blocks remain available for explicit BD-61 conversion.

2026-09-26 — Native ER insertion, readback, revision and guidance passed independent review at `0541350ad`; [BD-54 evidence](../evidence/BD-54/README.md) records the exact 25-example Mermaid 12.0.0 audit, native image, scorecard, desktop capture and iPad-width Chrome touch capture. Physical iPad Safari/Pencil remains the separate BD-52 checkpoint.

2026-09-26 — Native ER implementation is on the isolated BD-54 review branch. The exact Mermaid
`mermaid@12.0.0` docs file (SHA-256 `0be2f34ff578b2d86d0429ce288e8681ef46a27d645841a5162c78d501e5441b`)
has 25 `mermaid-example` fences; the vendored table checks each for full native conversion or a
named front-matter, Markdown, subgraph or styling refusal. The source/read/revise actions and
self-loop drag use native Board shapes and one patch. Local Board image, Chrome desktop and
touch-viewport screenshots, score and drag video are in `evidence/BD-54/`; the touch viewport
is not a physical iPad Safari run. Keep this ticket open for independent code review and the
physical iPad checkpoint.

### Historical planning-branch notes carried from 242d0cac4

2026-09-23 — Brian ruled yes on the dash. Non-identifying relationships convert to dashed lines through
[BD-58](58-arrow-ends-and-dash.md), instead of staying diagram-only.

# BD-60 — Mermaid is an input language for editable Board shapes

ID: BD-60
Status: done
Type: task
Priority: P1
Created: 2026-09-26
Spec: [Board](../spec.md)
Blocked by: [BD-53](53-mermaid-diagram-shapes.md) (the existing source shape and renderer must be handled without data loss)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

`boardMermaid` currently converts a supported flowchart, but adds one `{kind: "mermaid", source}` shape for every other type and for a flowchart the native reader refuses. Its `as: "diagram"` option can force even a supported flowchart into one block. The person can move or resize that block and edit its entire source, but cannot select, move, recolour, relabel or reconnect its internal elements. Brian's 2026-09-26 instruction supersedes the earlier hybrid insertion rule: an agent may write Mermaid because it is easy to write, but the Board must receive native editable elements.

## Outcome

- `boardMermaid` compiles an accepted source completely to ordinary Board shapes before it writes. The accepted subset is explicit per converter. Existing flowchart conversion is the first supported type; [BD-54](54-mermaid-er-native.md)–[BD-57](57-mermaid-mindmap-native.md) add ER, class, state and mindmap. Add further types as separate converter tickets. A source outside a supported subset gets a named, actionable refusal and leaves the board unchanged. It never silently becomes one opaque shape.
- Remove `as: "diagram"` from new authored insertion. The action's description and bundled guidance say which diagram types are native today; they do not promise all Mermaid syntax while only some can be edited.
- Keep the decoder, renderer and source editor for **existing** `mermaid` shapes until [BD-61](61-convert-existing-mermaid-shapes.md) can replace them explicitly. No startup migration and no deletion of a stored source. The board writer refuses every **new** opaque `mermaid` shape, not just the authored `boardMermaid` fallback: raw `board.patch add`, `replace` of a non-Mermaid shape, `set` that changes a shape's kind, clipboard duplicate and any other route to a fresh `mermaid` ID. `set`/`replace` of the same already-stored legacy ID may edit its source; state decode and restoring a previously archived board may read that existing record. These are not creation paths.
- A successful insertion uses namespaced, stable node IDs and edge IDs, bound endpoints and the existing native layout. It returns the created IDs and one `basedOnRevision`. It emits no stored Mermaid source or redundant grouping record. A collision, shape/operation budget, invalid label, unsupported construct or partial conversion fails before any patch.
- No extra SDK verb and no workflow semantics in Tend core. Conversion stays in `packages/kit/src/board-authoring/`; the one `board.patch` commits the resulting generic shapes. The existing [D047](../../../docs/decisions.md) source lens owns subsequent supported source revisions and preserves the fields source cannot spell.

## First vertical slice

Change the insertion gate and `boardMermaid`'s **flowchart** route: an accepted flowchart produces the current native boxes/arrows; a flowchart with unsupported syntax returns its parser's concrete refusal and writes nothing; `as: "diagram"` is no longer offered. An unsupported type such as `sequenceDiagram` returns `No native sequenceDiagram converter yet` with the supported types, and writes nothing. The same generic board writer rejects a direct new `mermaid` shape. The legacy `mermaid` shape still opens and renders. This makes the new contract visible without waiting for every converter.

## Interaction and output contract

- Each generated box and connector is an ordinary selectable Board element. Drag, text edit, colour, link, endpoint and route tools work on the element, not on a containing Mermaid shape. A manual move keeps a bound connector attached. The selection may include one or several generated elements, with no implicit group.
- The existing hand history records and undoes **the person's later edits** to these shapes. An agent's `boardMermaid` call is an external patch and is not inserted into the person's local undo stack; do not claim that one press undoes an agent insertion. A future user-facing import affordance may record its own one-patch inverse through the existing history.
- A legacy block's edit or removal must not create a misleading Undo entry whose inverse is forbidden as a new Mermaid `add`. Either provide a writer-verified exact restoration of that preexisting block, or omit that one inverse from hand history and explain why before a destructive hand action. Do not weaken the new-shape refusal to make Undo appear to work.
- `board.read` returns native geometry. The existing board SVG/PNG exporter draws those elements as geometry, so the agent sees the actual diagram instead of BD-53's placeholder. The source lens reconstructs only syntax it can honestly express and reports hand-only facts in `unsaid`.
- An insertion is one daemon patch, within `BOARD_MAX_OPS_PER_PATCH` and `BOARD_MAX_SHAPES`. Reject an oversized conversion instead of chunking it into partly visible boards. Preserve an existing board and selection on every refusal.

## Acceptance criteria

- [x] A supported flowchart through `boardMermaid` creates only `rect`/`ellipse`/`diamond` and bound `arrow`/`line` shapes with deterministic namespaced IDs. Its exported image has the actual nodes and connectors; the user can select and edit each independently.
- [x] Unsupported flowchart constructs and unsupported diagram headers refuse with the construct/type and supported subset. No `board.patch` call occurs, and no new `mermaid` shape appears. `as: "diagram"` is refused by the action schema.
- [x] The generic board writer rejects a new opaque `mermaid` shape from raw `board.patch add`, `replace` of a native shape, a kind-changing `set`, and clipboard/duplicate operations. A mixed patch with other valid ops fails whole. The `board.patch` catalogue and agent guidance no longer advertise Mermaid shape creation.
- [x] Two identical accepted sources, namespaces, destination geometry and board revisions produce identical operations. Existing IDs collide rather than overwrite. The shape and operation limits are checked before the write.
- [x] Move a generated node by hand, then revise its source label: the node keeps its position, colour and link, while its bound connector follows. A manual arrow bend survives a source revision that does not change that edge.
- [x] The person can still open and edit a previously stored `mermaid` shape with the same ID. Existing live and archived board state decodes unchanged; nothing converts on load or archive restore. Legacy removal and hand Undo have an honest tested behavior that does not reopen raw Mermaid creation.
- [x] Desktop and iPad proof shows the generated node selected, moved and text-edited separately, with its connector following; the agent image shows the same native drawing.

## Follow-ups and limits

[BD-54](54-mermaid-er-native.md)–[BD-57](57-mermaid-mindmap-native.md) remain the next native converter tasks. [BD-61](61-convert-existing-mermaid-shapes.md) handles sources already stored as blocks. Sequence diagrams are [BD-62](62-mermaid-sequence-native.md). Pie, gantt, timeline and other Mermaid types need a truthful mapping to editable Board elements and separate tickets before they are advertised as accepted. No generic SVG-to-path dump qualifies as element editability: it would leave labels, nodes and relations inseparable or unbound.

## Comments

2026-09-26 — Filed from Brian's newer instruction that Mermaid should be translated into native editable Board elements. This replaces BD-53's normal insertion fallback while preserving existing stored shapes. The older 2026-09-23 hybrid ruling remains historical context.

2026-09-26 — Implementation merged in [PR #432](https://github.com/brianjmeier/tend/pull/432). [BD-60 evidence](../evidence/BD-60/README.md) records the desktop browser, iPad-width touch emulation and agent image proof, with device and harness limits stated there.

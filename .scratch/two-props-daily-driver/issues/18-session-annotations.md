# 18 — Session annotations: the list's generic primitives

Type: task
Status: open

## Question

Implement ticket 17's proposal as decided: contexts annotate their sessions
through `setPresentation`, with **scenario-agnostic primitives** — Brian's
governing correction, verbatim: *"The context just allows the user to render
whatever and the Tend SDK provides the primities."* No primitive is named
for, justified by, or scoped to any example workflow. And retire the dormant
`presentation.text` channel in the same work.

## Spec (ticket 17 carries the full design; every seam is named there)

- `ContextPresentation` gains two optional fields:
  - `sessions`: record keyed by session id →
    `{ group?: string (≤48), rank?: number, depth?: number (0–4 int),
       marks?: [{ text: string (≤24, one line), tone: neutral|positive|
       warning|critical }] (≤3) }`
  - `groupOrder?: string[] (≤32)`
  - Bounds: ≤128 annotated ids; a named byte budget constant for the whole
    presentation document (sibling of `MAXIMUM_PRESENTATION_DOCUMENT_BYTES`).
    Offence handling matches the rest of presentation compilation (fail the
    publish with a message naming the property, never truncate silently).
  - **Unknown session ids are legal and silently unmatched** — watcher and
    registry race by construction. Annotations are replaced wholesale per
    publish and never persist (memory-only, honest fresh start).
- **Retire `presentation.text`**: the schema field, storage, wire carriage,
  and both decoders (daemon Effect schemas AND the renderer's exact-keys
  decode in `canvas-stream.ts`), plus every test pinning it. No legacy
  coddling — the field dies on both sides in one commit.
- Wire: `CanvasContextPresentation` (model.ts — schema, `freezePresentation`,
  `canvasPresentationsEqual`) carries the new fields inline; the renderer's
  hostile exact-keys decode admits them. `SessionView`, `CanvasSession`, the
  registry, and the agent rails change **not at all**.
- Renderer (`ContextRegion` → `SessionCard`):
  - No annotations → today's rendering, byte for byte.
  - Ungrouped rows first in today's order — except `rank` may order the
    plain list too (an author who computed an order needs no fake group).
  - Groups follow in `groupOrder`, then first-appearance; small printed
    header (static family, ticket 15); within a group sort by (rank, id);
    `depth` indents; `marks` print as firm tone chips beside the derived
    state stamp — which is never replaced or suppressed: what Tend knows
    stays Tend's to say.
- Doctrine: names stay generic (group/rank/depth/mark/tone — two-workflows
  test per field); no workflow words anywhere in core; examples may adopt
  the channel in userland only (the `core-imports` ratchet stands);
  session-list presentation must not depend on `boardEnabled`.

## Tests

Schema bounds (each limit red at limit+1, message names the property) ·
unknown-id annotations pass through unmatched · publish/replace wholesale ·
wire round-trip through BOTH decoders including the exact-keys admit ·
`presentation.text` gone from both sides (decode of a document carrying it:
per the renderer's hostile-decode convention for unknown keys) · renderer:
partition/sort/indent/marks, zero-annotation byte-identical default, stamp
never suppressed · one example watcher adopting the channel in userland as
proof (optional but preferred).

## Gates

`bun test` 0 fail · `bun run check-types` all three projects · no Rust
expected (the shell passes snapshot bytes through; if anything Rust-side
turns out to pin the presentation shape, run the full Rust gates too).

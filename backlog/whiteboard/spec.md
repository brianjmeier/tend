# Whiteboard follow-ups

Brian confirmed during cleanup that these remain candidates to reassess
together. No new implementation priority or design approval is implied.

## Motivation

[Visual pairing with the agent](../session-sheets/motivation.md) governs the
board and evidence-card direction. The board is the high-level place where
the human and agent discuss engineering ideas while looking at prototypes and
code. Both contribute, including code written by the human; the cards are
conversational references, not merely a record of finished agent work.
Required agent guidance and integrated pairing verification are tracked in
[SS-05](../session-sheets/issues/05-visual-pairing-skills.md).

## Candidates

- **Spawn from a shape.** A selected shape could offer an action to start and
  link a session. The current UI already delegates to authored intake and the
  daemon supports spawn-time linking. Verify the complete flow and remaining
  cross-device/context-board wiring; do not build a duplicate UI.
- **Relative placement helpers.** Resolve `below` / `rightOf` into geometry
  in the CLI or agent tool, if drawing experience shows they would help.
- **Mermaid-to-shapes.** Convert a textual diagram into positioned editable
  shapes outside the daemon. Decide whether this is useful enough to build.

- **File evidence cards.** Pin a file range beside a diagram and reopen its
  source; the proposed live-range behavior still needs a decision.
- **Page evidence cards.** Pin a frozen browser snapshot with its source URL.

The evidence-card proposals come from the
[session-sheet exploration](../session-sheets/spec.md). They will be built in
collaboration with Fable 5.1, with access to the linked artifact during
implementation, as Brian requested.

## Existing foundation and constraints

Drawing/editing, board reads, selection, undo/redo, session links and spawn-time
linking are implemented. The old framing document mixed shipped slices with
superseded semantic plan proposals; it is preserved in Git history.

The retained direction is geometric primitives with authored meaning. Helpers
produce ordinary shapes; they do not make core infer workers, tasks or stages.
Current sources: [board primitives](../../packages/boards/src/),
[board renderer](../../packages/renderer/src/sheet/),
[board/session operations](../../apps/daemon/src/sessions/session-boards.ts)
and [CLI](../../apps/cli/src/cli.ts). Cleanup found no relative-placement or
Mermaid conversion implementation in those surfaces.

## Tickets

- [WB-01 — Start a session from a whiteboard shape](issues/01-spawn-from-shape.md)
- [WB-02 — Place shapes relative to existing shapes](issues/02-relative-placement.md)
- [WB-03 — Convert Mermaid diagrams into editable shapes](issues/03-mermaid-to-shapes.md)
- [WB-04 — Pin file ranges onto a board](issues/04-file-evidence-cards.md)
- [WB-05 — Pin browser snapshots onto a board](issues/05-page-evidence-cards.md)
- [WB-06 — Editing a drawing through Mermaid, not only creating one with it](issues/06-mermaid-round-trip.md)
- [WB-07 — The board helpers re-derive what the boards package already knows](issues/07-board-helper-reuse.md)
